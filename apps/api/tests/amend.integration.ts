import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildExport, finishJob, sql, takeJob } from '@meetmomo/momo-database';
import { amendReply, resolveDate } from '@meetmomo/momo-core';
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
  const erase = async (extras: number[]) => {
    const plan = await (await s.a.request('/deletions/preview', 'POST', { key: 'job', extras })).json();
    const done = await s.a.request('/deletions', 'POST', { key: 'job', revision: plan.revision, extras });
    assert.equal(done.status, 201);
    return plan;
  };
  return { ...s, saturday, sunday, rows, find, plan, exported, erase, answer: (text: string) => (next = text) };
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
  assert.match(other.reply.reply, /没有改动/);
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
  const { plan, say, find, confirmAll, erase, sunday } = await setup(t);
  const first = await plan('下周六要参加面试');
  await say('面试改到下周日了');
  await say('面试改到下周日了');
  await confirmAll();
  assert.deepEqual(
    (await find('event')).map(c => c.proposal.date),
    [sunday]
  );
  await erase([first.row.source_no]);
  assert.deepEqual(await find('event'), []);
  assert.deepEqual(await find('event', 'superseded'), []);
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
