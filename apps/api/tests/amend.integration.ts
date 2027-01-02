import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { buildExport, finishJob, sql, takeJob } from '@meetmomo/momo-database';
import { amendReply, messages, resolveDate } from '@meetmomo/momo-core';
import { prepareDraft } from '@meetmomo/momo-llm';
import { claims, person, understandingSetup } from './understanding-fixture.ts';

// MOMO-US-119 · “说错了，是……”. Real database, engine, worker code and routes, a scripted model. The model claims in every
// draft that it has changed something, so what the user is told about a change can only come from the system.
const all = { events: true, reflection: true, people: true, traits: true };
const claim = '好的，已经帮你改好了。';
const zone = 'Asia/Shanghai';

async function setup(t, draft = claim) {
  const s = await understandingSetup(t, all);
  let next = draft;
  s.engine.provider.generate = async prompt => {
    s.prompts.push(prompt);
    return prepareDraft(prompt, next);
  };
  const [saturday, sunday] = ['下周六', '下周日'].map(day => resolveDate(day, s.clock, zone)!);
  const rows = (actor = s.a) =>
    actor.query(sql`select kind,state,key,value,proposal from memory_items order by created_at,kind,key`);
  const find = async (kind: string, state = 'confirmed', actor = s.a) =>
    (await s.candidates(actor)).filter(c => c.kind === kind && c.state === state);
  const plan = async (text: string, actor = s.a) => {
    const sent = await s.say(text, undefined, actor);
    await s.confirmAll(actor);
    return sent;
  };
  const exported = async () => {
    const { id } = await (await s.a.request('/exports', 'POST')).json();
    const [queued] = await s.a.query(sql`select id from outbox where reference=${id} and operation='export'`);
    const job = (await takeJob(s.worker, 3000, queued.id))!;
    assert.ok(await finishJob(s.worker, job, tx => buildExport(tx, id, s.clock)));
    return await (await s.a.request(`/exports/${id}`)).json();
  };
  // Replies come from an outside service, so a message that needed it is never sent twice.
  const outside = () => {
    s.engine.provider.localModel = undefined;
    s.engine.provider.external = { model: 'gpt-test', target: 'test-only' };
    s.engine.leaseMs = 4000;
  };
  // Answers one message while something else changes right before its transactions `from` to `to`. The first of them reads
  // what is saved, and the second stores the answer.
  const during = async (text: string, change: () => Promise<unknown>, from = 2, to = from) => {
    assert.equal((await s.a.send(text)).status, 202);
    const { engine } = s;
    const { db } = engine;
    let count = 0;
    engine.db = new Proxy(db, {
      get(target, name) {
        if (name !== 'transaction') return Reflect.get(target, name);
        return async (...work: Parameters<typeof db.transaction>) => {
          count++;
          if (count >= from && count <= to) await change();
          return target.transaction(...work);
        };
      }
    });
    try {
      const turn = await s.a.run();
      const [row] = await s.a.query(sql`select state,reply from turns where id=${turn.id}`);
      return { ...row, transactions: count } as { state: string; reply: string; transactions: number };
    } finally {
      engine.db = db;
    }
  };
  const erase = async (extras: number[]) => {
    const plan = await (await s.a.request('/deletions/preview', 'POST', { key: 'job', extras })).json();
    const done = await s.a.request('/deletions', 'POST', { key: 'job', revision: plan.revision, extras });
    assert.equal(done.status, 201);
    return plan;
  };
  return {
    ...s,
    saturday,
    sunday,
    rows,
    find,
    plan,
    exported,
    erase,
    outside,
    during,
    answer: (text: string) => (next = text)
  };
}

test('119.1 · 日期说错了：先看原日期和新日期，确认前不变，确认后仍是一条，两条来源都在', async t => {
  const { send, plan, find, saturday, sunday, act } = await setup(t);
  const first = await plan('下周六要参加面试');
  const [before] = await find('event');
  assert.equal(before.proposal.date, saturday);

  const second = await send('说错了，是下周日');
  const { title } = before.proposal;
  const change = {
    target: { kind: 'event', id: before.id },
    label: title,
    field: 'date',
    before: saturday,
    after: sunday
  };
  assert.equal(second.reply.reply, amendReply('zh-CN', { kind: 'ask', change } as any));
  assert.ok(second.reply.reply.includes(saturday) && second.reply.reply.includes(sunday));
  // Nothing changes yet, however long it waits.
  assert.deepEqual(
    (await find('event')).map(c => c.proposal.date),
    [saturday]
  );
  const [waiting] = await find('correction', 'proposed');
  assert.deepEqual(waiting.proposal, {
    of: 'event',
    item: before.id,
    label: title,
    field: 'date',
    before: saturday,
    after: sunday
  });

  assert.equal((await act(waiting, 'confirm')).status, 200);
  const [after, ...rest] = await find('event');
  assert.deepEqual(rest, []);
  assert.equal(after.id, before.id);
  assert.deepEqual(after.proposal, { ...before.proposal, date: sunday });
  assert.deepEqual(after.sources, [first.row.source_no, second.row.source_no]);
  assert.deepEqual(await find('correction', 'proposed'), []);
  assert.equal((await act(waiting, 'confirm')).status, 409, 'once');
});

test('119.1 · 接着说「对」就改，说「不用了」就不改', async t => {
  const { send, plan, find, saturday, sunday } = await setup(t);
  await plan('下周六要参加面试');
  await send('说错了，是下周日');
  assert.equal((await send('不用了')).reply.reply, amendReply('zh-CN', { kind: 'kept' }));
  assert.equal((await find('event'))[0].proposal.date, saturday);
  assert.deepEqual(await find('correction', 'proposed'), []);
  // The question is over. “对” answers nothing now.
  await send('对');
  assert.equal((await find('event'))[0].proposal.date, saturday);
  await send('说错了，是下周日');
  assert.match((await send('对的')).reply.reply, new RegExp(`^改好了，.*${sunday}`));
  assert.equal((await find('event'))[0].proposal.date, sunday);
});

test('119.2 · 身边的人和自己要求记的事，各改各的，别的不动', async t => {
  const { say, send, script, confirmAll, people, memory } = await setup(t);
  script.set('小林是我同学', claims([person('小林', '小林', 'classmate', '小林是我同学')]));
  await say('小林是我同学');
  await confirmAll();
  await send('帮我记住我周末常去河边跑步');
  await send('小林是我同事，不是同学');
  await send('对');
  await send('不是河边，是公园');
  assert.equal((await memory()).notes[0].text, '我周末常去河边跑步');
  assert.match((await send('是的')).reply.reply, /「我周末常去公园跑步」/);
  const [lin, ...others] = await people();
  assert.deepEqual(others, []);
  assert.deepEqual([lin.proposal.name, lin.proposal.relation], ['小林', 'colleague']);
  const { notes } = await memory();
  assert.deepEqual(
    notes.map(n => [n.text, n.sources.length]),
    [['我周末常去公园跑步', 2]]
  );
});

test('119.2 · 只说是哪个字的那个字，记着的名字也改对；还在等确认的直接改', async t => {
  const { say, send, script, confirmAll, people, candidates } = await setup(t);
  script.set('韩彬是我同事', claims([person('韩彬', '韩彬', 'colleague', '韩彬是我同事')]));
  await say('韩彬是我同事');
  await confirmAll();
  const asked = await send('不是彬，是文武斌的斌');
  assert.match(asked.reply.reply, /韩斌/);
  assert.equal((await people())[0].proposal.name, '韩彬');
  await send('对');
  assert.equal((await people())[0].proposal.name, '韩斌');
  script.set('周琦是我同学', claims([person('周琦', '周琦', 'classmate', '周琦是我同学')]));
  await say('周琦是我同学');
  await send('不是琦，是王字旁的琪');
  const waiting = (await candidates()).filter(({ state }) => state === 'proposed');
  assert.deepEqual(
    waiting.map(({ proposal }) => proposal.name),
    ['周琪']
  );
});

test('119.2 · 记的时候数字旁边有空格，改完是完整的新日期', async t => {
  const { send, memory } = await setup(t);
  await send('帮我记住我妈的生日是 11 月 20 号');
  await send('帮我记住我每天 10 点睡觉');
  const birthday = await send('说错了，我妈的生日是 11 月 21 号');
  assert.match(birthday.reply.reply, /「我妈的生日是 11 月 20 号」改成「我妈的生日是 11 月 21 号」/);
  await send('对');
  await send('不是10点，是11点');
  await send('对');
  assert.deepEqual((await memory()).notes.map(n => n.text).sort(), ['我妈的生日是 11 月 21 号', '我每天 11 点睡觉']);
});

test('119.3 · 喜好说错了，旧的不算以前的喜好', async t => {
  const { a, send, memory, prompts, answer } = await setup(t, '嗯。');
  await send('我喜欢紫色');
  await send('说错了，我喜欢的是蓝色');
  const facts = (await memory()).facts.map(f => [f.fact_key, f.value]);
  assert.deepEqual(facts, [['color', '蓝色']]);
  answer('我还不确定。');
  for (const thread of [a.id, await a.create()]) {
    await send('我以前喜欢什么颜色？', thread);
    assert.doesNotMatch(JSON.stringify(prompts.at(-1)), /紫色/);
    const { reply } = await send('我喜欢什么颜色？', thread);
    assert.match(JSON.stringify(prompts.at(-1)) + reply.reply, /蓝色/);
  }
  // Something that changed keeps its past.
  await send('我现在喜欢绿色');
  assert.deepEqual((await memory()).facts.map(f => f.value).sort(), ['绿色', '蓝色'].sort());
});

test('119.3 · 喜欢的颜色换几种说法更正都算，只说「是蓝色」要刚说到颜色', async t => {
  const { a, b, send, memory, answer, find } = await setup(t, '嗯。');
  const color = async (actor = a) =>
    (await memory(actor)).facts.filter(f => f.fact_key === 'color' && f.active).map(f => f.value);
  // The same word in a note is not what was misstated.
  await send('帮我记住我给女儿买了紫色书包');
  for (const text of [
    '说错了，是蓝色',
    '不对，是蓝色',
    '我最喜欢的颜色其实是蓝色',
    '我最喜欢的颜色应该是蓝色',
    '我最喜欢的颜色改成蓝色了',
    '我最喜欢的颜色不是紫色，是蓝色',
    'My favorite color is actually blue',
    '我不喜欢紫色了，喜欢蓝色'
  ]) {
    await send('我最喜欢的颜色是紫色');
    assert.deepEqual(await color(), ['紫色'], text);
    await send(text);
    assert.deepEqual(await color(), ['蓝色'], text);
  }
  assert.equal((await memory()).notes[0].text, '我给女儿买了紫色书包');
  // Twice in a row, and right after Momo has said the wrong one.
  await send('不对，是绿色');
  assert.deepEqual(await color(), ['绿色']);
  await send('今天好累');
  const unrelated = await send('不对，是红色');
  assert.equal(unrelated.prompt.memoryNote, 'unchanged');
  assert.deepEqual(await color(), ['绿色']);
  const later = await a.create();
  await send('不对，是红色', later);
  assert.deepEqual(await color(), ['绿色']);
  answer('你提过自己喜欢绿色。');
  await send('你还记得我喜欢什么吗', later);
  answer('嗯。');
  const known = await send('不对，是红色', later);
  assert.deepEqual(await color(), ['红色']);
  assert.match(JSON.stringify(known.prompt.context), /红色/);
  assert.doesNotMatch(JSON.stringify(known.prompt.context), /绿色/);
  for (const text of ['我妈最喜欢的颜色其实是蓝色', '那件衣服其实是蓝色', '翻译一下，我最喜欢的颜色其实是蓝色']) {
    await send(text, later);
    assert.deepEqual(await color(), ['红色'], text);
  }
  assert.deepEqual(await find('correction', 'proposed'), []);
  // Somebody else may have said it to a device in the room, so it is not put in words the user did not say.
  await send('我最喜欢的颜色是红色', later);
  await a.send('说错了，是蓝色', undefined, later);
  await a.query(sql`update turns set remember='ask' where state='queued'`);
  await a.run();
  assert.deepEqual(await color(), ['红色']);
  assert.equal((await a.query(sql`select 1 from memory_items where kind='told'`)).length, 0);
  // Nothing is on record here, so there is nothing to put right.
  await send('说错了，是蓝色', undefined, b);
  assert.deepEqual(await color(b), []);
});

test('119.2,6 · 只说「是蓝色」时，说的是刚记下的事或者东西，喜欢的颜色不动', async t => {
  const { a, send, memory, answer, find } = await setup(t, '嗯。');
  const color = async () => (await memory()).facts.filter(f => f.fact_key === 'color').map(f => [f.value, f.active]);
  await send('我最喜欢的颜色是紫色');
  await send('帮我记住我给女儿买了紫色书包');
  const asked = await send('不是紫色，是蓝色');
  assert.match(asked.reply.reply, /「我给女儿买了紫色书包」改成「我给女儿买了蓝色书包」/);
  await send('对');
  assert.deepEqual(
    (await memory()).notes.map(n => n.text),
    ['我给女儿买了蓝色书包']
  );
  assert.deepEqual(await color(), [['紫色', true]]);

  for (const [input, reply, said] of [
    ['我今天买了个新杯子', '是你喜欢的紫色吗？', '不是，是蓝色的'],
    ['猜猜我今天穿的什么颜色', '紫色？你最喜欢紫色了。', '错啦，是蓝色'],
    ['我妈生日快到了，她也喜欢紫色', '那送她紫色的围巾吧，她喜欢紫色。', '说错了，是蓝色'],
    ['随便聊聊', '好呀。', '我奶奶以前喜欢紫色，现在喜欢蓝色']
  ] as const) {
    answer(reply);
    await send(input);
    answer('嗯。');
    await send(said);
    assert.deepEqual(await color(), [['紫色', true]], said);
  }
  // Something else came in between, even if that is gone again or somebody in the room said it.
  const thread = await a.create();
  for (const heard of [false, true]) {
    await send('我最喜欢的颜色是紫色', thread);
    await a.send('窗帘挑了紫色', undefined, thread);
    if (heard) {
      await a.query(sql`update turns set remember='ask' where state='queued'`);
      await a.run();
    } else await a.query(sql`update turns set state='cancelled' where state='queued'`);
    await send('不对，是蓝色', thread);
    assert.equal((await memory()).facts.find(f => f.active).value, '紫色');
  }
  assert.deepEqual(await find('correction', 'proposed'), []);
});

test('119.3 · 以前喜欢的和现在喜欢的一句话说完，现在的不说成以前的', async t => {
  const { send } = await setup(t, '嗯。');
  await send('我最喜欢的颜色是紫色');
  const { prompt } = await send('我以前喜欢紫色，现在喜欢蓝色');
  assert.deepEqual(prompt.context, ['你提过自己喜欢蓝色。']);
});

test('114.9 · 不喜欢原来的颜色了，新的只在等确认，回复就不说改好了', async t => {
  const { say, answer } = await setup(t, '嗯。');
  await say('我最喜欢的颜色是紫色');
  answer('改好了，天蓝衬你。');
  assert.equal(
    (await say('我不怎么喜欢紫色了 显老 还是天蓝好看')).reply.reply,
    '天蓝衬你。「喜欢的颜色是天蓝色」放进待确认了，在「记忆与数据」里点一下确认才算数。'
  );
});

test('119.3,6 · 关掉长期记忆，同一次会话里更正颜色也算，要翻译的和说东西的不算', async t => {
  const { a, send, answer } = await setup(t, '嗯。');
  assert.equal((await a.request('/memory', 'PUT', { enabled: false })).status, 204);
  for (const [said, reply, now] of [
    ['说错了，是蓝色', '好的。', '蓝色'],
    ['我最喜欢的颜色不是紫色，是蓝色', '好的。', '蓝色'],
    ['翻译一下，我最喜欢的颜色其实是蓝色', '好的。', '紫色'],
    ['不是，是蓝色的', '你今天的衣服也是紫色吗？', '紫色']
  ] as const) {
    const thread = await a.create();
    answer(reply);
    await send('我最喜欢的颜色是紫色', thread);
    answer('嗯。');
    await send(said, thread);
    // Both as it is said and when the conversation is read again later.
    const { prompt, reply: known } = await send('我最喜欢什么颜色？', thread);
    assert.match(JSON.stringify(prompt?.context ?? []) + known.reply, new RegExp(`喜欢${now}`), said);
    assert.doesNotMatch(JSON.stringify(prompt?.context ?? []) + known.reply, now === '蓝色' ? /紫色/ : /蓝色/, said);
  }
});

test('119.4 · 两件都可能时先问，没有记录的账号照常接话', async t => {
  const { b, send, plan, find, rows, saturday, sunday } = await setup(t);
  await plan('下周六要参加面试');
  await plan('下周六要去看牙');
  const before = await rows();
  const { reply } = await send('说错了，是下周日');
  assert.match(reply.reply, /^你说的是哪一件？1\. .*2\. /);
  assert.deepEqual(await rows(), before);
  await send('第二件');
  const dates = Object.fromEntries((await find('event')).map(c => [c.proposal.title, c.proposal.date]));
  assert.deepEqual(Object.values(dates).sort(), [saturday, sunday].sort());
  assert.match(
    Object.keys(dates).find(title => dates[title] === sunday)!,
    /牙/
  );

  const other = await send('说错了，是下周日', undefined, b);
  assert.deepEqual(await rows(b), []);
  // Nothing was there to change, so nobody says that it was.
  assert.equal(other.prompt.memoryNote, 'unchanged');
  assert.doesNotMatch(other.reply.reply, /改好了/);
  assert.match(other.reply.reply, /这件事我这里没有记过，不用改。$/);
});

test('119.5 · 日期更正不碰居住地，城市更正仍按原来的规则', async t => {
  const { send, plan, memory, find, sunday } = await setup(t);
  const city = async () => (await memory()).facts.filter(f => f.fact_key === 'city').map(f => f.value);
  await send('我住在宁波');
  await plan('下周六要参加面试');
  await send('说错了，是下周日不是下周六');
  await send('对');
  assert.equal((await find('event'))[0].proposal.date, sunday);
  assert.deepEqual(await city(), ['宁波']);
  await send('说错了，不是宁波，是杭州');
  assert.deepEqual(await city(), ['杭州']);
  // The right one first is the same correction.
  await send('说错了，是湖州不是杭州');
  assert.deepEqual(await city(), ['湖州']);
});

test('119.6 · 不是在更正记忆的话，什么都不改，也不问', async t => {
  const { say, send, plan, script, confirmAll, rows, find } = await setup(t, '嗯嗯。');
  script.set('小林是我同学', claims([person('小林', '小林', 'classmate', '小林是我同学')]));
  await plan('下周六要参加面试');
  await say('小林是我同学');
  await confirmAll();
  await send('帮我记住我周末常去河边跑步');
  await send('我喜欢紫色');
  const before = await rows();
  for (const text of [
    '你说错了，首都是堪培拉',
    '不对，三乘七是二十一',
    '你算错了，应该是四十二',
    '小林说他记错了，聚会是下周日',
    '老师说考试不是下周六，是下周日',
    '如果面试不是下周六，是下周日就好了',
    '要是小林是我同事不是同学就好了',
    '开玩笑的，小林不是同学，是外星人',
    '面试是不是下周日？',
    '我是不是记错了，面试是下周日吗',
    '面试好像不是下周六，可能是下周日',
    '我以为面试是下周日',
    '不是我不想跑步，是真的太累了',
    '跑步不是为了瘦，是为了开心',
    '今天考试把紫色写成了绿色，写错了好几个字',
    '同事把会议时间写错了，害我白跑一趟',
    '我不是在生气，我是有点累',
    '河边的风不是很大，是很舒服',
    'You got it wrong, the capital is Canberra',
    'My friend said the interview is not on Saturday'
  ])
    await send(text);
  assert.deepEqual(await rows(), before);
  assert.deepEqual(await find('correction', 'proposed'), []);
});

test('119.7 · 改过以后旧日期不再给模型，重放、导出都没有旧值，删掉更正消息时那件安排一起删', async t => {
  const { a, send, plan, find, prompts, exported, erase, saturday, sunday, work, answer } = await setup(t, '加油。');
  const first = await plan('下周六要参加面试');
  const second = await send('说错了，是下周日');
  const third = await send('对');
  answer('加油。');
  for (const thread of [a.id, await a.create()]) {
    const asked = await send('面试准备得怎么样了，我有点紧张', thread);
    const prompt = JSON.stringify(prompts.at(-1));
    assert.doesNotMatch(prompt + asked.reply.reply, new RegExp(`${saturday}|下周六`));
  }
  // The job of the first message runs again and cannot bring its date back.
  await a.query(sql`update outbox set state='queued',lease_until=null where id=${first.job}`);
  await work(first.job);
  assert.deepEqual(
    (await find('event')).map(c => c.proposal.date),
    [sunday]
  );
  const file = await exported();
  assert.deepEqual(
    file.about.events.map(e => [e.proposal.date, e.sources]),
    [[sunday, [first.row.source_no, second.row.source_no]]]
  );
  assert.doesNotMatch(JSON.stringify([file.about, file.candidates, file.facts, file.notes]), new RegExp(saturday));

  const plan2 = await erase([second.row.source_no]);
  assert.ok(plan2.turns.includes(second.row.source_no) && plan2.turns.includes(third.row.source_no));
  assert.deepEqual(await find('event'), []);
  assert.equal((await a.query(sql`select count(*)::int as n from memory_items where kind='correction'`))[0].n, 0);
});

test('119.7 · 移除说过更正的会话，更正过的事一起删；还没确认的更正只删它自己', async t => {
  const { a, send, plan, find, saturday } = await setup(t);
  await plan('下周六要参加面试');
  const waiting = await a.create();
  await send('说错了，是下周日', waiting);
  assert.equal((await a.request(`/conversations/${waiting}`, 'DELETE')).status, 204);
  assert.deepEqual(
    (await find('event')).map(c => c.proposal.date),
    [saturday]
  );
  assert.deepEqual(await find('correction', 'proposed'), []);
  const changed = await a.create();
  await send('说错了，是下周日', changed);
  await send('对', changed);
  assert.equal((await a.request(`/conversations/${changed}`, 'DELETE')).status, 204);
  assert.deepEqual(await find('event'), []);
});

test('119.7 · 改期：删掉最早说起的消息，改期后的那条也删；提出两遍都确认仍是一条', async t => {
  const { a, plan, say, find, confirmAll, erase, sunday } = await setup(t);
  const first = await plan('下周六要参加面试');
  await say('面试改到下周日了');
  const again = await say('面试改到下周日了');
  assert.equal((await find('event', 'proposed')).length, 1);
  // Each message added one of its own before 2027, and those are still there.
  await a.query(sql`insert into memory_items(user_id,turn_id,source_no,kind,key,state,proposal,consent_version,data_version,created_at)
    select user_id,${again.turn.id},${again.row.source_no},kind,key,state,proposal,consent_version,data_version,created_at from memory_items
    where kind='event' and state='proposed'`);
  await confirmAll();
  assert.deepEqual(
    (await find('event')).map(c => c.proposal.date),
    [sunday]
  );
  await erase([first.row.source_no]);
  assert.deepEqual(await find('event'), []);
  assert.deepEqual(await find('event', 'superseded'), []);
});

test('119.7 · 改过期的安排名称说错了，改期前的各条一起改，说过它的消息不再给模型；只改日期时它们不变', async t => {
  const { a, clock, send, say, plan, find, prompts, erase, exported, sunday, saturday } = await setup(t, '嗯。');
  const [first, moved, other] = ['下周六要去看牙', '看牙改到下周日了', '下周六要参加面试'] as const;
  const history = async () => {
    await send('今天天气不错');
    return prompts.at(-1).history.map(({ input }) => input) as string[];
  };
  const events = async () =>
    (
      await a.query(sql`select state,proposal->>'title' as title,proposal->>'date' as date from memory_items where kind='event'
      order by source_no`)
    ).map(e => [e.state, e.title, e.date]);
  await plan(first);
  await plan(other);
  await plan(moved);
  // Nobody has answered this one yet.
  await say('看牙改到下周五了');
  const friday = resolveDate('下周五', clock, zone)!;

  // Only the date was wrong: the day before the plan was moved is still what it was.
  await send('看牙说错了，是下周四');
  await send('对');
  const thursday = (await find('event')).find(c => c.proposal.title === '看牙')!.proposal.date;
  assert.deepEqual(await events(), [
    ['superseded', '看牙', saturday],
    ['confirmed', '参加面试', saturday],
    ['confirmed', '看牙', thursday],
    ['proposed', '看牙', friday]
  ]);
  // The model is not given the day it had first. The plan was moved since, so it would be a wrong one (MOMO-US-016).
  const given = await history();
  assert.ok(thursday !== sunday && given.includes(other) && !given.includes(first));

  const corrected = await send('不是看牙，是洗牙');
  assert.match((await send('对')).reply.reply, /^改好了，「洗牙」/);
  assert.deepEqual(await events(), [
    ['superseded', '洗牙', saturday],
    ['confirmed', '参加面试', saturday],
    ['confirmed', '洗牙', thursday],
    ['proposed', '洗牙', friday]
  ]);
  const left = await history();
  assert.ok(left.includes(other));
  assert.deepEqual(
    left.filter(input => input.includes('看牙')),
    []
  );
  assert.ok((await a.history()).replies.some(({ input }) => input === first));
  const file = await exported();
  assert.doesNotMatch(JSON.stringify([file.about, file.candidates]), /看牙/);
  // The new title comes from the message that corrected it, at every date.
  await erase([corrected.row.source_no]);
  assert.deepEqual(await events(), [['confirmed', '参加面试', saturday]]);
});

test('119.8 · 打字和说话更正都一样：改成病、欠款或开门的码时，不存也不念出来', async t => {
  const { a, send, memory, act } = await setup(t, '嗯。');
  // What was spoken arrives as text with how it sounded.
  const speak = async (input: string) => {
    const sent = await a.request(`/conversations/${a.id}/turns`, 'POST', {
      input,
      client_message_id: randomUUID(),
      mood: 'neutral'
    });
    assert.equal(sent.status, 202);
    await a.run();
    return { reply: (await a.history()).replies.at(-1) };
  };
  await send('帮我记住我周三下午去游泳');
  for (const [said, secret] of [
    ['不是游泳，是去做透析', /透析/],
    ['不是去游泳，是还小陶三千', /三千/],
    ['不是游泳，是去拿降压药', /降压/]
  ] as const)
    for (const tell of [send, speak]) {
      const { reply } = await tell(said);
      assert.equal(reply.reply, amendReply('zh-CN', { kind: 'sensitive', before: '我周三下午去游泳' }), said);
      assert.doesNotMatch(JSON.stringify(await a.query(sql`select value,proposal from memory_items`)), secret);
      const [held] = (await memory()).notes;
      assert.deepEqual([held.text, held.held], ['我周三下午去游泳', true]);
      assert.equal((await act(held, 'confirm')).status, 200);
    }
});

test('119.7 · 聊了几千句、记了上千条以后，照样有回复，说错的那几句仍不给模型', async t => {
  const { a, send, plan, find, prompts } = await setup(t, '嗯。');
  await plan('下周六要参加面试');
  await send('说错了，是下周日');
  await send('对');
  await send('今天去公园走了走');
  // Removed messages and rejected items count too, so nothing here needs a reply or a decision of its own.
  await a.query(sql`insert into turns(user_id,conversation_id,client_message_id,source_no,kind,state,removed_at,data_version,memory_version)
    select ${a.user},${a.id},gen_random_uuid(),100000+n,'normal','removed',now(),0,0 from generate_series(1,6000) n`);
  await a.query(sql`insert into memory_items(user_id,turn_id,source_no,kind,key,state,consent_version,data_version)
    select user_id,id,source_no,'event','event/'||id,'rejected',0,0 from turns where source_no>100000 order by source_no limit 2000`);
  const { reply } = await send('今天天气不错');
  assert.equal(reply.reply, '嗯。');
  assert.equal((await find('event')).length, 1);
  const inputs = prompts.at(-1).history.map(({ input }) => input);
  assert.ok(inputs.includes('今天去公园走了走') && !inputs.some(input => /面试|说错了/.test(input)), inputs.join());
});

test('119.8 · 改成的内容属于不保存的，原来那条停用，由用户决定留还是删', async t => {
  const { a, send, memory, act, prompts } = await setup(t, '嗯。');
  await send('帮我记住我周三下午去游泳');
  const { reply } = await send('不是游泳，是去看抑郁症');
  assert.equal(reply.reply, amendReply('zh-CN', { kind: 'sensitive', before: '我周三下午去游泳' }));
  assert.doesNotMatch(reply.reply, /抑郁/);
  const [held] = (await memory()).notes;
  assert.deepEqual([held.text, held.held], ['我周三下午去游泳', true]);
  assert.doesNotMatch(JSON.stringify(await a.query(sql`select value,proposal from memory_items`)), /抑郁/);
  await send('我周三下午一般去做什么来着？', await a.create());
  assert.deepEqual(prompts.at(-1).context, []);
  assert.equal((await act(held, 'confirm')).status, 200);
  const [kept] = (await memory()).notes;
  assert.equal(kept.held, undefined);
  await send('不是游泳，是去看抑郁症');
  assert.equal((await act((await memory()).notes[0], 'reject')).status, 200);
  assert.deepEqual((await memory()).notes, []);
});

test('119.8 · 改成的敏感内容对得上两件、三件时，先问哪一件，任何一处都不出现新内容', async t => {
  const { a, send, memory, exported, act, find, plan, rows } = await setup(t, '嗯。');
  const logged: string[] = [];
  const write = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((chunk, ...rest) => {
    logged.push(String(chunk));
    return write(chunk, ...rest);
  }) as typeof write;
  t.after(() => (process.stdout.write = write));
  const clean = async (secret: RegExp) => {
    const { replies } = await a.history();
    assert.doesNotMatch(JSON.stringify(replies.map(r => r.reply)), secret);
    assert.doesNotMatch(
      JSON.stringify(
        await a.query(sql`select to_jsonb(m) as row from memory_items m union all select to_jsonb(o) from outbox o`)
      ),
      secret
    );
    const file = await exported();
    assert.doesNotMatch(JSON.stringify([file.about, file.candidates, file.facts, file.notes]), secret);
    assert.doesNotMatch(logged.join(''), secret);
  };
  await send('帮我记住我周三下午去游泳');
  await send('帮我记住我周五晚上也去游泳');
  const before = await rows();
  const { reply } = await send('不是游泳，是去看抑郁症');
  assert.match(
    reply.reply,
    /敏感信息我都不保存.*哪一件？1\. 「我周五晚上也去游泳」。2\. 「我周三下午去游泳」|1\. 「我周三下午去游泳」。2\. 「我周五晚上也去游泳」/
  );
  assert.deepEqual(await rows(), before, 'nothing changes before the user says which');
  await clean(/抑郁/);
  const picked = await send('第一件');
  assert.match(picked.reply.reply, /「我周三下午去游泳」已经停用/);
  assert.deepEqual((await memory()).notes.map(n => [n.text, !!n.held]).sort(), [
    ['我周三下午去游泳', true],
    ['我周五晚上也去游泳', false]
  ]);
  await clean(/抑郁/);
  const held = (await memory()).notes.find(n => n.held);
  assert.equal((await act(held, 'confirm')).status, 200);

  await send('帮我记住我周日陪女儿游泳');
  await send('不是游泳，是去做化疗');
  await send('都是');
  assert.deepEqual(
    (await memory()).notes.map(n => !!n.held),
    [true, true, true]
  );
  await clean(/化疗/);

  await plan('下周六要参加面试');
  await plan('下周日要准备面试');
  await send('说错了，不是面试，是看病');
  assert.match((await send('第二件')).reply.reply, /「准备面试」已经停用/);
  assert.deepEqual(
    (await find('event')).map(c => c.proposal.title),
    ['参加面试']
  );
  assert.deepEqual(
    (await find('event', 'held')).map(c => c.proposal.title),
    ['准备面试']
  );
  await clean(/看病/);
});

test('119.8 · 敏感的新内容也对得上身边的人时，只停用记的事，这一轮不会卡住', async t => {
  const { a, say, send, script, confirmAll, people, memory, act, rows } = await setup(t, '嗯。');
  script.set('小林是我同学', claims([person('小林', '小林', 'classmate', '小林是我同学')]));
  await say('小林是我同学');
  await confirmAll();
  const lin = (await people())[0];
  const held = async () => (await memory()).notes.filter(n => n.held).map(n => n.text);
  const free = async () => {
    for (const note of (await memory()).notes.filter(n => n.held))
      assert.equal((await act(note, 'confirm')).status, 200);
  };
  await send('帮我记住我周三和小林打球');
  const { reply } = await send('不是小林，是心理咨询师');
  assert.equal(reply.reply, amendReply('zh-CN', { kind: 'sensitive', before: '我周三和小林打球' }));
  assert.deepEqual(await held(), ['我周三和小林打球']);
  assert.equal((await send('第一件')).row.state, 'committed');
  await free();
  await send('帮我记住我周五和小林游泳');
  for (const [answer, stopped] of [
    ['第一件', ['我周三和小林打球']],
    ['都是', ['我周三和小林打球', '我周五和小林游泳']]
  ] as const) {
    const asked = await send('不是小林，是心理咨询师');
    assert.match(asked.reply.reply, /哪一件？1\. 「我周三和小林打球」。2\. 「我周五和小林游泳」。说/);
    const { row } = await send(answer);
    assert.equal(row.state, 'committed');
    assert.deepEqual((await held()).sort(), [...stopped].sort(), answer);
    await free();
  }
  assert.deepEqual((await people())[0], lin);
  assert.doesNotMatch(JSON.stringify(await rows()), /心理咨询/);
  assert.doesNotMatch(JSON.stringify((await a.history()).replies.map(r => r.reply)), /心理咨询/);
});

test('119.5 · 更正里说的是别人或别的事，居住地不变；先说对的也不会多出一条', async t => {
  const { send, memory, answer } = await setup(t);
  const city = async () => (await memory()).facts.filter(f => f.fact_key === 'city').map(f => f.value);
  await send('我住在杭州');
  answer('嗯。');
  for (const text of [
    '说错了，我妈在湖州不是杭州',
    '说错了，公司在湖州不是杭州',
    '说错了，演唱会在湖州，不是杭州',
    '说错了，出差地点是湖州不是杭州',
    '说错了，不是杭州，是公司在湖州',
    '我不是住在杭州，是出差'
  ]) {
    await send(text);
    assert.deepEqual(await city(), ['杭州'], text);
  }
  await send('说错了，我现在住在湖州不是杭州');
  assert.deepEqual(await city(), ['湖州']);
});

test('119.3 · 喜好说错了，即使有别的记录带着同一个词，改的也是喜好，不去问那条记录', async t => {
  const { send, memory, find } = await setup(t, '嗯。');
  const facts = async () => (await memory()).facts.map(f => f.value).sort();
  await send('我喜欢紫色');
  await send('我喜欢跑步');
  for (const text of ['我给女儿买了紫色书包', '我周末常去河边跑步', '我喜欢紫色的那条裙子', '我喜欢的季节是秋天'])
    await send(`帮我记住${text}`);
  const notes = (await memory()).notes.map(n => n.text);
  assert.equal(notes.length, 4);
  await send('说错了，我喜欢的不是紫色，是蓝色');
  assert.deepEqual(await facts(), ['蓝色', '跑步'].sort());
  await send('说错了，我喜欢的不是跑步，是游泳');
  assert.deepEqual(await facts(), ['蓝色', '游泳'].sort());
  await send('说错了，我喜欢的是绿色');
  assert.deepEqual(await facts(), ['绿色', '游泳'].sort());
  assert.deepEqual(
    (await memory()).notes.map(n => n.text),
    notes
  );
  assert.deepEqual(await find('correction', 'proposed'), []);
  // Said of the thing itself, it is still that thing.
  assert.match((await send('书包不是紫色的，是蓝色的')).reply.reply, /「我给女儿买了蓝色书包」/);
});

test('119.3 · 否认的不是记着的那个值，就不当成喜好或居住地说错了，去问带着那个词的记录', async t => {
  const { send, memory } = await setup(t, '嗯。');
  const facts = async () => (await memory()).facts.map(f => f.value).sort();
  await send('我住在杭州');
  await send('我喜欢红色');
  const known = await facts();
  for (const text of ['我家在梅花园小区', '快递放到梅花园门口', '我喜欢紫色的那条裙子']) await send(`帮我记住${text}`);
  const place = await send('说错了，我住在桂花园，不是梅花园');
  assert.match(place.reply.reply, /哪一件？.*桂花园小区.*桂花园门口/);
  for (const text of ['我喜欢的不是紫色，是蓝色', '说错了，我喜欢的不是紫色，是蓝色']) {
    const dress = await send(text);
    assert.match(dress.reply.reply, /要把「我喜欢紫色的那条裙子」改成「我喜欢蓝色的那条裙子」吗/, text);
  }
  assert.deepEqual(await facts(), known);
});

test('119.3 · 说错的是别的颜色，记着的那个还算以前喜欢过', async t => {
  const { send, memory } = await setup(t, '嗯。');
  await send('我喜欢红色');
  await send('说错了，我喜欢的不是紫色，是蓝色');
  assert.deepEqual((await memory()).facts.map(f => [f.value, f.active]).sort(), [
    ['红色', false],
    ['蓝色', true]
  ]);
});

test('119.4 · 没有改动时，不带「说错了」的更正也不会得到「改好了」；真改了的照常说', async t => {
  const { a, send, rows } = await setup(t);
  await send('我住在宁波');
  const before = await rows();
  for (const text of [
    '说错了，不是糖醋鱼，是红烧肉',
    '说错了，不是小王，是小张',
    '看牙是 9 号，不是 8 号',
    '小芹不是我前同事，是我前房东',
    'Marcus is my brother in law lol not my cousin'
  ]) {
    const sent = await send(text, await a.create());
    assert.equal(sent.prompt.memoryNote, 'unchanged', text);
    assert.doesNotMatch(sent.reply.reply, /改好了/, text);
    assert.match(sent.reply.reply, /没有改动|Nothing I keep was changed/, text);
    // Nothing about where the user lives was used, so forgetting that later leaves this reply alone.
    assert.ok(!sent.row.used_keys.includes('city'), text);
  }
  assert.deepEqual(await rows(), before);
  const city = await send('说错了，不是宁波，是杭州');
  assert.equal(city.prompt.memoryNote, undefined);
  assert.match(city.reply.reply, /改好了/);
  // A text that was worked on may well be “改好了”.
  const text = await send('帮我改写这句：他不是老师，是医生');
  assert.equal(text.prompt.memoryNote, undefined);
  assert.match(text.reply.reply, /改好了/);
});

test('119.4 · 前面只是让它帮个别的忙，也不会得到「改好了」', async t => {
  const { a, send, rows } = await setup(t);
  for (const before of ['你帮我记住了吗', '帮我看看今天穿什么', '帮我提醒一下下周六面试']) {
    const thread = await a.create();
    await send(before, thread);
    const sent = await send('面试是下周日，不是下周六', thread);
    // Nothing was there to change. The day that is right waits for the user, and the reply says that.
    assert.equal(sent.prompt.memoryNote, 'waits', before);
    assert.doesNotMatch(sent.reply.reply, /改好了/, before);
    assert.match(sent.reply.reply, /待确认/, before);
  }
  assert.deepEqual(await rows(), []);
});

test('119.4 · 照着答复里教的那句话说，就会问要不要改', async t => {
  const { send, plan, find, clock } = await setup(t);
  const next = new Date(Date.UTC(clock.getUTCFullYear(), clock.getUTCMonth() + 1, 8));
  const [year, month] = next.toISOString().split('-');
  await plan(`${year}年${Number(month)}月8号要去看牙`);
  const refused = await send('看牙的日子说错了');
  const taught = refused.reply.reply.match(/比如「(.+)」/)![1]!;
  assert.match((await send(taught)).reply.reply, new RegExp(`日期从 ${year}-${month}-08.*改成 ${year}-${month}-09`));
  await send('对');
  assert.equal((await find('event'))[0].proposal.date, `${year}-${month}-09`);
});

test('119.10 · 更正的是从没记过的事：改对的名字留着，直说没有记过，不教怎么说；记着的才说怎么改', async t => {
  const { a, say, plan, rows, answer } = await setup(t, '改好了，骆晴，骆驼的骆。这回记住了？');
  const conversation = await a.create();
  const sent = await say('同事的名字我写错了 是骆晴 不是洛晴', conversation);
  assert.match(sent.reply.reply, /骆晴，骆驼的骆/);
  assert.match(sent.reply.reply, /这件事我这里没有记过，不用改。$/);
  assert.doesNotMatch(sent.reply.reply, /改好了|看牙/);
  assert.deepEqual(await rows(), []);
  // Something that is kept could be meant, and the old and the new were both said. Nobody is told to say it that way.
  await plan('我下周六要和骆晴爬山');
  answer(claim);
  const other = await say('是骆驼的骆 不是洛阳的洛', conversation);
  assert.match(other.reply.reply, /没有改动我记着的内容，要改请到「记忆与数据」。$/);
  assert.doesNotMatch(other.reply.reply, /看牙|改好了/);
});

test('119.4 · 写到一半改细节，改好的文字原样给用户', async t => {
  const { a, send, answer } = await setup(t, '好的。');
  const written = '帮你改成周日了：“各位同事，周日晚上六点聚餐，地点不变，收到请回复。”';
  await send('帮我写个通知：周六晚上六点聚餐');
  answer(written);
  for (const text of ['时间不是周六，是周日', '地点不是三楼，是五楼']) {
    const sent = await send(text);
    assert.equal(sent.prompt.memoryNote, undefined, text);
    assert.equal(sent.reply.reply, written, text);
  }
  // Without a task before it, the claim goes and the text stays.
  const alone = await send('时间不是周六，是周日', await a.create());
  assert.equal(alone.prompt.memoryNote, 'unchanged');
  assert.match(alone.reply.reply, /^“各位同事.*请回复。”这句话没有改动/);
});

for (const where of ['本机模型', '外部模型'])
  test(`119.1 · 问过以后那条在记忆页改了、停用了、撤回了或没有了，再回「对」照常有答复，什么都不改（${where}）`, async t => {
    const s = await setup(t);
    const { a, send, find, plan, memory, act, edit, script, say, confirmAll, people, rows, outside, saturday } = s;
    script.set('小林是我同学', claims([person('小林', '小林', 'classmate', '小林是我同学')]));
    await say('小林是我同学');
    await confirmAll();
    await plan('下周六要参加面试');
    await send('帮我记住我周三下午去游泳');
    if (where === '外部模型') outside();
    const gone = amendReply('zh-CN', { kind: 'gone' });
    // Whatever happened to it, the answer is a plain one, the outdated question goes, and the chat goes on.
    const answered = async (text = '对') => {
      const before = (await rows()).filter(r => r.kind !== 'correction');
      const { row, reply } = await send(text);
      assert.deepEqual([row.state, reply.reply], ['committed', gone]);
      assert.deepEqual(
        (await rows()).filter(r => r.kind !== 'correction'),
        before
      );
      assert.deepEqual(await find('correction', 'proposed'), []);
      assert.equal((await send('今天天气不错')).row.state, 'committed');
    };

    await send('不是周三，是周四下午');
    const [note] = (await memory()).notes;
    const reworded = await a.request(`/notes/${note.id}`, 'POST', {
      revision: note.revision,
      text: '我周三上午去游泳'
    });
    assert.equal(reworded.status, 200);
    await answered();
    assert.equal((await memory()).notes[0].text, '我周三上午去游泳');

    await send('小林是我同事，不是同学');
    const [lin] = await people();
    assert.equal((await edit(lin.id, { action: 'rename', revision: lin.revision, name: '小琳' })).status, 200);
    await answered();
    assert.equal((await people())[0].proposal.relation, 'classmate');

    await send('面试不是下周六，是下周日');
    await a.query(sql`update memory_items set state='held',revision=revision+1 where kind='event'`);
    await answered('是的');
    await a.query(sql`update memory_items set state='confirmed',revision=revision+1 where kind='event'`);

    await send('面试不是下周六，是下周日');
    const [event] = await find('event');
    assert.equal((await act(event, 'withdraw')).status, 200);
    await answered('好的');
    assert.equal((await find('event', 'withdrawn'))[0].proposal.date, saturday);

    // Turned down on the memory page, or gone together with its thing.
    await send('不是上午，是下午');
    assert.equal((await act((await find('correction', 'proposed'))[0], 'reject')).status, 200);
    await answered();
    await send('不是上午，是下午');
    await a.query(sql`delete from memory_items where kind='note'`);
    await answered();

    // “不用了” to an outdated question leaves everything as it is too.
    await send('帮我记住我周三下午去游泳');
    await send('不是周三，是周四下午');
    await a.query(sql`update memory_items set revision=revision+1 where kind='note'`);
    assert.equal((await send('不用了')).reply.reply, amendReply('zh-CN', { kind: 'kept' }));
    assert.deepEqual(await find('correction', 'proposed'), []);
  });

test('119.4 · 问过是哪一件以后，列出的条目变了，「第一件」不会改到别的条目', async t => {
  const { a, send, plan, find, act, saturday } = await setup(t);
  for (const text of ['下周六要参加面试', '下周六要去看牙', '下周六要看演唱会']) await plan(text);
  assert.match((await send('说错了，是下周日')).reply.reply, /哪一件？1\. .*2\. .*3\. /);
  const [first] = (await a.query(
    sql`select id from memory_items where kind='event' order by proposal->>'date',source_no`
  )) as any[];
  const listed = (await find('event')).find(c => c.id === first.id);
  assert.equal((await act(listed, 'withdraw')).status, 200);
  const { reply } = await send('第一件');
  assert.equal(reply.reply, amendReply('zh-CN', { kind: 'gone' }));
  assert.deepEqual(
    (await find('event')).map(c => c.proposal.date),
    [saturday, saturday]
  );
});

for (const where of ['本机模型', '外部模型'])
  test(`119.1 · 提交前那一刻条目变了，重新看一遍再答，不会一直重试（${where}）`, async t => {
    const { a, send, plan, find, during, outside, saturday, sunday } = await setup(t);
    await plan('下周六要参加面试');
    if (where === '外部模型') outside();
    const bump = () => a.query(sql`update memory_items set revision=revision+1 where kind='event'`);
    // Changed once: the question is about what is there now.
    const asked = await during('说错了，是下周日', bump);
    assert.equal(asked.state, 'committed');
    assert.match(asked.reply, new RegExp(`${saturday}.*${sunday}`));
    // Changed between reading and storing “对”: nothing is overwritten.
    const agreed = await during('对', bump);
    assert.deepEqual([agreed.state, agreed.reply], ['committed', amendReply('zh-CN', { kind: 'gone' })]);
    assert.equal((await find('event'))[0].proposal.date, saturday);
    // It never stops changing. The turn still ends, and does not claim anything.
    const never = await during('说错了，是下周日', bump, 2, Infinity);
    assert.deepEqual([never.state, never.reply], ['committed', messages['zh-CN'].unavailable]);
    assert.ok(never.transactions < 40, `${never.transactions}`);
    assert.equal((await send('今天天气不错')).row.state, 'committed');
    await send('说错了，是下周日');
    await send('对');
    assert.equal((await find('event'))[0].proposal.date, sunday);
  });

test('119.9 · 确认过的安排说不去了，先回应，后面跟一句问，答应了才取消，说不用就留着', async t => {
  const { a, say, find, plan, candidates, answer, saturday } = await setup(t);
  answer('膝盖要紧，先歇着。爬山那条我划掉了。');
  await plan('下周六跟老同学去爬山');
  const text = async (input: string) => (await say(input)).reply.reply;
  const question = `要取消 ${saturday}（周六）的「跟老同学去爬山」吗？回「对」我就取消。`;
  assert.equal(await text('爬山不去了 膝盖不行'), `膝盖要紧，先歇着。${question}`);
  assert.equal((await find('event')).length, 1);
  assert.match(await text('不用'), /没有改动|还是原来/);
  assert.equal((await find('event')).length, 1);
  // Talking about something else answers nothing. Of this draft nothing is left that is true, so the written question stands alone.
  answer('好，已经帮你取消了。');
  const alone = `${question.slice(0, -1)}，没回之前还在。也可以在「记忆与数据」里决定。`;
  assert.equal(await text('爬山取消了'), alone);
  await say('今天好冷');
  await say('对');
  assert.equal((await find('event')).length, 1);
  assert.equal(await text('爬山取消了'), alone);
  assert.equal(await text('取消吧'), `取消了，${saturday}（周六）的「跟老同学去爬山」不再算你的安排。`);
  assert.equal((await find('event')).length, 0);
  // Nothing brings it back, and a day asked about later is free.
  assert.equal((await candidates()).filter(({ state }) => ['proposed', 'confirmed'].includes(state)).length, 0);
  const [{ n }] = await a.query(
    sql`select count(*)::int as n from memory_items where kind='event' and state in ('confirmed','proposed')`
  );
  assert.equal(n, 0);
});

for (const where of ['本机模型', '外部模型'])
  test(`106.9 · 写回复的时候在记忆页上确认了，就不说已经拿掉（${where}）`, async t => {
    const s = await setup(t);
    const { say, candidates, outside, engine, saturday } = s;
    await say('下周六跟老同学去爬山');
    if (where === '外部模型') outside();
    let calls = 0;
    engine.provider.generate = async prompt => {
      calls++;
      for (const plan of (await candidates()).filter(({ state }) => state === 'proposed'))
        assert.equal((await s.act(plan, 'confirm')).status, 200);
      return prepareDraft(prompt, '好，爬山那条划掉了。今天早点睡。');
    };
    const { reply } = (await say('爬山不去了')).reply;
    const [plan] = await candidates();
    assert.deepEqual([plan.state, plan.proposal.date], ['confirmed', saturday]);
    assert.equal(calls, where === '外部模型' ? 1 : 2);
    // Looked at again, the user is asked. A reply that was paid for is not made twice, and loses only what is not true.
    if (where === '外部模型') assert.equal(reply, '今天早点睡。');
    else assert.match(reply, /^今天早点睡。要取消 .*「跟老同学去爬山」吗？回「对」我就取消。$/);
  });

test('119.9 · 问过以后在记忆页上改了，答应也不取消；心情不好时不问，照常陪着', async t => {
  const { a, say, find, plan, answer, prompts } = await setup(t);
  answer('我在。');
  await plan('下周六跟老同学去爬山');
  assert.match((await say('爬山不去了')).reply.reply, /^我在。要取消 .*「跟老同学去爬山」/);
  const [item] = await find('event');
  assert.equal((await a.request(`/candidates/${item.id}/withdraw`, 'POST', { revision: item.revision })).status, 200);
  assert.match((await say('对')).reply.reply, /没有改动/);
  await plan('下周日跟老同学去看展');
  const sad = await say('好难过 看展也不去了');
  assert.equal(sad.reply.reply, '我在。');
  assert.match(prompts.at(-1).context.join(), /确认过的「跟老同学去看展」（[\d-]+（周日））还记着，没有取消/);
  assert.equal((await find('event')).length, 1);
});

test('119.9 · 一件说成了另一天，问的是改日期；改期照旧等确认', async t => {
  const { say, find, plan, answer, saturday, sunday } = await setup(t);
  answer('知道了。');
  await plan('下周六跟老同学去爬山');
  assert.ok(
    (await say('不对 我又看了一眼短信 是下周日')).reply.reply.startsWith(
      `要把「跟老同学去爬山」的日期从 ${saturday}（周六）改成 ${sunday}（周日）吗`
    )
  );
  await say('不用');
  assert.equal((await say('爬山改到下周日了')).reply.reply, '知道了。');
  const [moved, ...more] = await find('event', 'proposed');
  assert.deepEqual(more, []);
  assert.equal(moved.proposal.date, sunday);
  const [kept] = await find('event');
  assert.equal(moved.proposal.replaces, kept.id);
  assert.equal(kept.proposal.date, saturday);
});

test('119.9 · 说那天的讲座不行了，先问要不要取消；接着说改到哪天，就按改期等确认', async t => {
  const { say, find, plan, answer, saturday, sunday } = await setup(t);
  answer('家里的事要紧。');
  await plan('下周六跟老同学去听讲座');
  await plan('下周三要参加面试');
  await say('今天好冷');
  assert.match(
    (await say('老同学说下周六晚上不行了 家里有事')).reply.reply,
    /^家里的事要紧。要取消 .*「跟老同学去听讲座」吗？/
  );
  assert.equal((await say('那就改到下周日')).reply.reply, '家里的事要紧。');
  const [moved, ...more] = await find('event', 'proposed');
  assert.deepEqual(more, []);
  assert.deepEqual([moved.proposal.title, moved.proposal.date], ['跟老同学去听讲座', sunday]);
  assert.ok((await find('event')).some(({ proposal }) => proposal.date === saturday));
  // Tired is a reason not to go and no low mood, so it is asked about.
  answer('那就歇一天。要不要我帮你取消？');
  // Two questions that want a yes would leave nobody sure what “对” answers.
  assert.match((await say('好累 面试不去了')).reply.reply, /^那就歇一天。要取消 [^？]*「参加面试」吗？[^？]*$/);
});

// The plan of that day is another one, or nobody said which one.
test('119.11 · 别人来不了、自己的习惯今天偷懒，都不问要不要取消那天另一件安排', async t => {
  const { say, find, plan, answer } = await setup(t);
  await plan('下周六晚上去听音乐会');
  for (const [input, draft] of [
    ['小赵下周六加班 来不了我家', '那你们另约一天吧。'],
    ['我一般周六去打球 下周六懒得动', '歇一天也好。'],
    ['下周六我妹不去爬山了', '她也想歇歇吧。'],
    ['算了 不去了', '不去也行。']
  ] as const) {
    answer(draft);
    assert.equal((await say(input)).reply.reply, draft, input);
  }
  assert.equal((await find('event')).length, 1);
  // Named by what it is, it is asked about.
  answer('音乐会可惜了。');
  assert.match((await say('音乐会不去了 崴了脚')).reply.reply, /^音乐会可惜了。要取消 .*「听音乐会」吗？/);
});

// The same thing is there as a plan and in what they asked to have remembered. They hear about both, and neither comes back.
test('106.11, 114.12, 119.9 · 取消的安排也在让我记住的话里时，问的是安排，答应后两处都说清楚', async t => {
  const { a, say, answer, plan, prompts, saturday, find } = await setup(t);
  const notes = async () => (await (await a.request('/memory')).json()).notes as any[];
  const text = async (input: string, draft: string) => {
    answer(draft);
    return (await say(input)).reply.reply;
  };
  answer('记下了，下周六晚上公司年会。');
  await plan('下周六晚上公司年会 记一下');
  const named = `${saturday}（周六）的「公司年会」`;
  assert.equal(
    await text('年会不去了 有点远', '远就算了。年会那条我划掉了。'),
    `远就算了。要取消 ${named}吗？回「对」我就取消。`
  );
  assert.equal((await notes())[0].now, undefined);
  assert.match(await text('你取消了没', '取消了，放心。'), /^记着呢：/);
  assert.match(await text('年会不去了', '好。'), /^要取消/);
  assert.equal(
    await text('对', '好。'),
    `取消了，${named}不再算你的安排。你让我记住的「下周六晚上公司年会」也不再当成要做的事，想删掉就到「记忆与数据」。`
  );
  assert.deepEqual((await notes())[0].now, ['off']);
  // Asked about it, the reply tells it the way it is now, and names it once.
  assert.equal(await text('你取消了没', '取消了，放心。'), '取消了，放心。');
  assert.equal(await text('你记了没', '记着呢。'), `${named}取消了，不再算你的安排。`);
  await say('年会穿什么好', await a.create());
  assert.match(prompts.at(-1).context.join(), /里面的安排后来没有留下，不要当成还要去/);
  assert.equal((await find('event')).length, 0);
});

test('106.11 · 一句话里记了两件安排，取消一件只说那一件，另一件照旧', async t => {
  const { a, say, answer, plan, prompts, saturday, sunday } = await setup(t);
  const notes = async () => (await (await a.request('/memory')).json()).notes as any[];
  answer('记下了。');
  await plan('下周六公司年会 下周日家庭聚餐 都帮我记一下');
  answer('好。');
  assert.match((await say('年会不去了')).reply.reply, /^要取消/);
  // The words hold another plan, so nobody is told that they are over.
  assert.equal((await say('对')).reply.reply, `取消了，${saturday}（周六）的「公司年会」不再算你的安排。`);
  assert.deepEqual((await notes())[0].now, [{ title: '公司年会', off: true }]);
  await say('聚餐带点什么好', await a.create());
  const told = prompts.at(-1).context.join();
  assert.match(told, /里面的「公司年会」后来没有留下，不要当成还要去/);
  assert.match(told, new RegExp(`${sunday}（.*）家庭聚餐`));
  // Asked by name much later, each of them gets its own answer.
  const other = await a.create();
  answer('记着呢。');
  assert.equal(
    (await say('年会那条你记了没', other)).reply.reply,
    `${saturday}（周六）的「公司年会」取消了，不再算你的安排。`
  );
  answer('取消了。');
  assert.equal((await say('聚餐那条你取消了没', other)).reply.reply, `记着呢：${sunday}（周日）的「家庭聚餐」。`);
});

test('115.8, 119.9 · 说安排取消了又请它记一下，问的是那件安排，不另记一句', async t => {
  const { a, say, answer, plan, saturday, find } = await setup(t);
  const notes = async () => (await (await a.request('/memory')).json()).notes as any[];
  await plan('下周六晚上公司年会');
  answer('好，记下了，年会取消了。');
  assert.match((await say('年会取消了 记一下')).reply.reply, /^要取消 .*「公司年会」吗？/);
  assert.deepEqual(await notes(), []);
  assert.equal((await say('对')).reply.reply, `取消了，${saturday}（周六）的「公司年会」不再算你的安排。`);
  assert.equal((await find('event')).length, 0);
});

test('114.12 · 问「你记了没」：改过的说现在的日子，同一件事只说一遍，删过别的也还认得', async t => {
  const { a, say, answer, plan, confirmAll, erase, saturday, sunday } = await setup(t);
  const text = async (input: string, draft: string, where?: string) => {
    answer(draft);
    return (await say(input, where)).reply.reply;
  };
  answer('记下了，下周六晚上公司年会。');
  await plan('下周六晚上公司年会 记一下');
  const there = `记着呢：${saturday}（周六）的「下周六晚上公司年会」。`;
  assert.equal(await text('年会那条你记了没', '还没呢。'), there);
  // Moved: it waits, and once confirmed the new day is the answer.
  await text('年会改到下周日了', '好。');
  assert.equal(
    await text('你记了没', '记了。'),
    `${sunday}（周日）的「公司年会」放进待确认了，在「记忆与数据」里点一下确认才算数。`
  );
  await confirmAll();
  const now = `记着呢：${sunday}（周日）的「公司年会」。`;
  assert.equal(await text('年会那条你加上了没', '还没呢。', await a.create()), now);
  // Something else was deleted since.
  await erase([]);
  assert.equal(await text('年会那条你加上了没', '还没呢。', await a.create()), now);
  // What is put down by itself counts as well.
  const other = await a.create();
  await text('叫我阿屿吧', '好。', other);
  assert.equal(await text('你记了没', '还没呢。', other), '记着呢：「你叫阿屿」。');
});

test('119 · 说「推迟到周日」，提出的是原来那一周的周日', async t => {
  const { say, plan, find, sunday } = await setup(t);
  await plan('下周六要看演唱会');
  await say('演唱会推迟到周日');
  assert.deepEqual(
    (await find('event', 'proposed')).map(c => c.proposal.date),
    [sunday]
  );
});

test('119.1 · 写更正时数据库不收，这一轮也会结束，后面的话照常回答', async t => {
  const { a, send, plan, find, during, saturday } = await setup(t);
  await plan('下周六要参加面试');
  // Every second transaction stores the answer.
  let calls = 0;
  const refuse = async () => {
    if (calls++ % 2 === 0) throw Object.assign(new Error('refused'), { cause: { code: '23514' } });
  };
  const sent = await during('说错了，是下周日', refuse, 2, 10);
  assert.deepEqual([sent.state, sent.reply], ['committed', messages['zh-CN'].unavailable]);
  assert.equal((await find('event'))[0].proposal.date, saturday);
  assert.equal((await send('今天天气不错', a.id)).row.state, 'committed');
});

test('119.1 · 更正的话里顺带说「把原来那条删掉」，照样先问要不要改，不只讲怎么删', async t => {
  const { send, rows } = await setup(t);
  await send('帮我记住我周三下午去游泳');
  for (const text of ['说错了，不是周三，是周四，把原来那条删掉', '不是周三，是周四，错的那条删了吧'])
    assert.match((await send(text)).reply.reply, /要把「我周三下午去游泳」改成「我周四下午去游泳」吗？/, text);
  // Nothing to correct: then it is about deleting.
  assert.match((await send('把游泳那条删掉')).reply.reply, /^还没有删掉任何东西。.*「我周三下午去游泳」/);
  assert.equal((await rows()).filter(({ kind, state }) => kind === 'note' && state === 'kept').length, 1);
});

test('119.12 · 问了要不要取消、没有回答，以后说到那天就写明用户说过不去了；再说一遍，再问一次', async t => {
  const { a, say, find, plan, answer, prompts, saturday } = await setup(t);
  await plan('下周六表弟来找我玩');
  const [{ proposal }] = await find('event');
  const question = `要取消 ${saturday}（周六）的「${proposal.title}」吗？回「对」我就取消。`;
  answer('那就下回再聚。');
  assert.equal((await say('表弟下周六来不了了 车票没抢到')).reply.reply, `那就下回再聚。${question}`);
  await say('今天好冷');
  // The next day, in another conversation. It is not cancelled, and nobody may speak of it as if it stood.
  const next = await a.create();
  await say('我下周六有什么安排', next);
  const told = () => prompts.at(-1).context.join('\n');
  assert.match(told(), /用户跟你说过这件不去了。问过要不要取消，还没有回答/);
  assert.equal((await find('event')).length, 1);
  // The written list says so as well, in words meant for the user.
  answer('我不清楚。');
  const list = (await say('你都知道我些啥', next)).reply.reply;
  assert.match(list, /表弟[^，。]*（你说过不去了，还没有取消）/);
  assert.doesNotMatch(list, /不要当成/);
  answer('是我没记牢。');
  assert.equal((await say('早就说了他不来了', next)).reply.reply, `是我没记牢。${question}`);
  assert.match((await say('不用', next)).reply.reply, /还是原来/);
  // It stays, so it stands again.
  await say('我下周六有什么安排', await a.create());
  assert.match(told(), /表弟/);
  assert.doesNotMatch(told(), /说过这件不去了/);
  // With nothing asked about, the same words are about something else.
  answer('下回吧。');
  assert.equal((await say('早就说了他不来了', await a.create())).reply.reply, '下回吧。');
  await say('表弟下周六来不了了', next);
  await say('早就说了他不来了', next);
  assert.match((await say('对', next)).reply.reply, /^取消了/);
  assert.equal((await find('event')).length, 0);
});

test('119.12 · 答应取消的那句里又说了别的，回应留着，后面写明取消了', async t => {
  const { say, find, plan, answer, saturday } = await setup(t);
  await plan('下周六表弟来找我玩');
  const [{ proposal }] = await find('event');
  answer('真可惜。');
  await say('表弟下周六来不了了 车票没抢到');
  answer('他也不好受，别怪他。我给你取消了。');
  assert.equal(
    (await say('唉 取消 人家都忙成那样了')).reply.reply,
    `他也不好受，别怪他。取消了，${saturday}（周六）的「${proposal.title}」不再算你的安排。`
  );
  assert.equal((await find('event')).length, 0);
});

test('119.13 · 更正安排里的名字时还说了别的，回应留着，后面短短问一句，答应了才改', async t => {
  const { say, find, plan, answer } = await setup(t);
  await plan('下周六跟晓芸去挑窗帘');
  const title = async () => (await find('event'))[0].proposal.title;
  const before = await title();
  answer('打字快了谁都这样。我给你改好了。');
  const question = `要把「${before}」改成「${before.replace('晓芸', '晓云')}」吗？回「对」我就改。`;
  assert.equal((await say('说错了 是晓云不是晓芸 我打字从来不看屏幕')).reply.reply, `打字快了谁都这样。${question}`);
  assert.equal(await title(), before);
  await say('不用');
  assert.equal(await title(), before);
  // Nothing else is said, so the written question is the whole answer.
  assert.match((await say('说错了，是晓云不是晓芸')).reply.reply, /^要把.*没回之前还是原来的/);
  await say('不用');
  await say('说错了 是晓云不是晓芸 我打字从来不看屏幕');
  assert.match((await say('对')).reply.reply, /^改好了/);
  assert.equal(await title(), before.replace('晓芸', '晓云'));
});

test('114.14 · 问的那天没有记着安排，草稿编了一件，就照实说没有记到', async t => {
  const { a, say, plan, answer } = await setup(t);
  await plan('下周六跟老同学去爬山');
  answer('下周日你约了小茹看展，早点出门。');
  const text = async (input: string) => (await say(input, await a.create())).reply.reply;
  assert.equal(await text('我下周日有没有安排'), '我这里没有记到安排，也可能有你还没确认的。');
  answer('下周六你约了老同学爬山。');
  assert.equal(await text('我下周六有没有安排'), '下周六你约了老同学爬山。');
  answer('下周日空着，睡个懒觉。');
  assert.equal(await text('我下周日有没有安排'), '下周日空着，睡个懒觉。');
});
