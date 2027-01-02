import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sql } from '@meetmomo/momo-database';
import { recallMessage, recalledPerReply } from '@meetmomo/momo-core';
import { captureLog } from '@meetmomo/momo-probe/log';
import { plainKeys, understandingSetup } from './understanding-fixture.ts';

// MOMO-US-118 · a confirmed thing said in other words. Real database, engine and routes. The picker is scripted: it sees
// exactly what a self-hosted model would be sent, and names the titles it picks.
const day = 86_400_000;
const interview = '明天要见 HR，好紧张';
async function setup(t) {
  const s = await understandingSetup(t, { events: true, reflection: true, people: true, traits: true } as any);
  const lists: { input: string; text: string; titles: string[] }[] = [];
  let answer: (titles: string[], entries: any[]) => unknown = () => ({ numbers: [] });
  s.engine.recall = {
    version: 'recall-test',
    async pick(input, entries, signal) {
      const titles = entries.map(entry => entry.title);
      lists.push({ input, text: recallMessage(input, entries), titles });
      const value = await answer(titles, [...entries]);
      signal.throwIfAborted();
      return value;
    }
  };
  // Picks the lines that contain one of these.
  const picks = (...parts: string[]) => {
    answer = titles => ({
      numbers: parts.map(part => titles.findIndex(title => title.includes(part)) + 1).filter(n => n > 0)
    });
  };
  const on = (days: number) =>
    new Date(+s.clock + days * day).toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' });
  // Plans confirmed earlier, all from one message.
  async function plans(list: [title: string, days: number, state?: string][], actor = s.a) {
    const { turn } = await s.send('先记几件安排', undefined, actor);
    for (const [title, days, state = 'confirmed'] of list)
      await actor.query(sql`insert into memory_items(user_id,turn_id,source_no,kind,key,proposal,state,consent_version,data_version,created_at)
        select user_id,id,source_no,'event',${`event/${title}`},${JSON.stringify({ title, date: on(days) })}::jsonb,${state},memory_version,data_version,${s.clock}
        from turns where id=${turn.id}`);
  }
  const logged: string[] = [];
  t.after(captureLog((_level, line) => logged.push(line)));
  return { ...s, lists, picks, on, plans, logged, answer: (next: typeof answer) => (answer = next) };
}

test('118.3 · 只说「明天要见 HR」也接得上面试，只带安排和日期', async t => {
  const { a, send, plans, picks, lists, on } = await setup(t);
  await plans([
    ['参加面试', 1],
    ['给猫打疫苗', 9]
  ]);
  picks('面试');
  const { prompt, row } = await send(interview, await a.create());
  assert.deepEqual(prompt.context, [
    `用户说的可能是确认过的这件安排：${on(1)}（明天）参加面试。只知道安排和日期，不要编造公司、地点和经过。对不上时不要提。`
  ]);
  const [{ id, source_no }] = await a.query(
    sql`select id,source_no from memory_items where kind='event' and proposal->>'title'='参加面试'`
  );
  assert.deepEqual(plainKeys(row), [`event:${id}`]);
  assert.deepEqual(row.context_sources, [source_no]);
  // The model of our own saw numbers, titles and dates, and nothing else.
  assert.equal(
    lists.at(-1)!.text,
    `清单：\n1. 参加面试（${on(1)}）\n2. 给猫打疫苗（${on(9)}）\n\n用户刚说：${JSON.stringify('明天要见 HR,好紧张')}`
  );
  // How long it took is kept with the other steps, without content.
  const [turn] = await a.query(sql`select timings from turns where input=${interview}`);
  assert.equal(typeof turn.timings.recall, 'number');
});

test('118.4 · 有 8 件安排时每轮最多带 5 条，先带日期最近的，分不清就先问', async t => {
  const { a, send, plans, picks, lists, on } = await setup(t);
  await plans([
    ['给猫打疫苗', 20],
    ['牙科复查', 3],
    ['眼科复查', 5],
    ['交房租', 2],
    ['取蛋糕', 9],
    ['看画展', 12],
    ['换轮胎', 15],
    ['参加面试', 1]
  ]);
  const chat = await a.create();
  // Two that share the word: both, and ask.
  const two = await send('复查终于弄完了', chat);
  assert.deepEqual(two.prompt.context, [
    `用户确认过多件安排：${on(3)}（还有 3 天）牙科复查；${on(5)}（还有 5 天）眼科复查。不确定指哪件时先问清楚，不要猜。`
  ]);
  // Two that a model cannot tell apart: the same.
  picks('眼科', '牙科');
  const doctor = await send('大夫说一切正常', chat);
  assert.deepEqual(doctor.prompt.context, two.prompt.context);
  // Nothing named: the nearest five, and how many there are besides.
  picks();
  const all = await send('终于搞定了', chat);
  const nearest = ['参加面试', '交房租', '牙科复查', '眼科复查', '取蛋糕'];
  const [line] = all.prompt.context;
  assert.equal(all.prompt.context.length, 1);
  assert.deepEqual(
    [...line.matchAll(/\d{4}-\d\d-\d\d（[^）]+）([^；。]+)/g)].map(([, title]) => title),
    nearest
  );
  assert.match(line, /另有 3 件离今天更远的没有列出。不确定指哪件时先问清楚/);
  assert.equal(plainKeys(all.row).length, recalledPerReply);
  // Five is the limit for what a model picks too, plans and notes together.
  await send('记住我周末常去河边跑步', chat);
  const before = lists.length;
  picks('给猫', '看画展', '换轮胎', '取蛋糕', '河边', '面试', '房租');
  const most = await send('这阵子要跑的地方好多啊', chat);
  assert.equal(lists.length, before + 1);
  // The two named before are still in the talk, so this answer rests on them as well (MOMO-US-016).
  const earlier = plainKeys(doctor.row);
  assert.equal(plainKeys(most.row).filter(key => !earlier.includes(key)).length, recalledPerReply);
  assert.match(
    most.prompt.context[0],
    new RegExp(`${on(1)}（明天）参加面试；${on(2)}（还有 2 天）交房租；${on(9)}（还有 9 天）取蛋糕`)
  );
});

test('118.5 · 忘记、撤回、结束、过期和别的账号的内容不进清单，关闭记忆后不生成清单', async t => {
  const s = await setup(t);
  const { a, b, send, plans, picks, lists, candidates, act, memory } = s;
  await plans([
    ['参加面试', 1],
    ['给猫打疫苗', 9],
    ['看画展', 12],
    ['交房租', -1],
    ['换轮胎', 4, 'proposed']
  ]);
  await plans([['参加乐队面试', 1]], b);
  await send('记住我把备用钥匙放在鞋柜里');
  await send('记住我喝豆浆要加盐');
  const plan = async (title: string) => (await candidates()).find(c => c.proposal?.title === title);
  assert.equal((await act(await plan('给猫打疫苗'), 'end')).status, 200);
  assert.equal((await act(await plan('看画展'), 'withdraw')).status, 200);
  const note = (await memory()).notes.find(n => n.text.includes('豆浆'));
  const target = { key: 'notes', item: note.id, extras: [] };
  const { revision } = await (await a.request('/deletions/preview', 'POST', target)).json();
  assert.equal((await a.request('/deletions', 'POST', { ...target, revision })).status, 201);
  picks('面试');
  const chat = await a.create();
  const { prompt } = await send(interview, chat);
  assert.deepEqual(lists.at(-1)!.titles, ['参加面试', '我把备用钥匙放在鞋柜里']);
  // The reply model, which may be an outside service, gets the chosen one only.
  assert.match(JSON.stringify(prompt), /参加面试/);
  assert.doesNotMatch(JSON.stringify(prompt), /备用钥匙|豆浆|疫苗|画展|房租|轮胎|乐队/);

  // Forgotten between the list and the reply: it is read again, so it is not used.
  const found = (await candidates()).find(c => c.proposal?.title === '参加面试');
  s.answer(async titles => {
    assert.equal((await act(found, 'withdraw')).status, 200);
    return { numbers: [titles.indexOf('参加面试') + 1] };
  });
  assert.deepEqual((await send('后天又要去见一次 HR', chat)).prompt.context, []);

  picks('钥匙');
  const count = lists.length;
  assert.equal((await a.request('/memory', 'PUT', { enabled: false })).status, 204);
  assert.deepEqual((await send('进不了家门怎么办呀', chat)).prompt.context, []);
  assert.equal(lists.length, count, 'no list is made');
});

test('118.6 · 住址和称呼换个说法问，开着和关着它的结果一样：现在的只有当前值，问到以前才有以前的', async t => {
  const { a, say, send, plans, picks, lists, engine } = await setup(t);
  await plans([['参加面试', 1]]);
  for (const fact of ['我叫小雨', '我住在苏州', '我搬到杭州了', '以后叫我阿宁']) await say(fact);
  picks('面试');
  const picker = engine.recall;
  const asked = async (input: string) => {
    const seen = [];
    for (const recall of [undefined, picker]) {
      engine.recall = recall;
      const { reply, prompt } = await send(input, await a.create());
      const facts = prompt.context.filter(line => !line.includes('面试'));
      seen.push({ reply: reply.reply, facts, name: prompt.userName });
    }
    return seen as [any, any];
  };
  for (const input of ['我如今在哪座城市落脚来着', '我现在是哪里人了', '我现在住哪', '你该怎么喊我']) {
    const [off, on] = await asked(input);
    assert.deepEqual(on, off, input);
    assert.doesNotMatch(JSON.stringify(on), /苏州|小雨/, input);
    if (input === '我现在住哪') assert.match(JSON.stringify(on), /杭州/);
  }
  for (const input of ['我以前住哪', '搬家之前我在哪个城市']) {
    const [off, on] = await asked(input);
    assert.deepEqual(on, off, input);
    if (input === '我以前住哪') assert.match(JSON.stringify(on), /苏州/);
  }
  // What counts by date is never put to the picker.
  assert.ok(lists.length);
  assert.doesNotMatch(JSON.stringify(lists.map(list => list.titles)), /苏州|杭州|小雨|阿宁/);
});

test('118.7 · 超时、出错或编号不在清单里时回复照常，记录里没有内容', async t => {
  const s = await setup(t);
  const { a, send, plans, logged } = s;
  s.engine.recallTimeoutMs = 60;
  await plans([['参加面试', 1]]);
  const chat = await a.create();
  const stuck = Promise.withResolvers<void>();
  t.after(() => stuck.resolve());
  for (const [reason, answer] of [
    ['timeout', () => stuck.promise],
    [
      'error',
      () => {
        throw new Error('model down');
      }
    ],
    ['invalid', () => '我觉得是第一件'],
    ['unlisted', () => ({ numbers: [7, 0, -1] })]
  ] as const) {
    s.answer(answer as any);
    logged.length = 0;
    const { reply, prompt } = await send(interview, chat);
    assert.equal(reply.kind, 'normal', reason);
    assert.deepEqual(prompt.context, [], reason);
    const faults = logged.filter(line => line.includes('recall_fault'));
    assert.equal(faults.length, 1, reason);
    assert.match(faults[0]!, new RegExp(`"reason":"${reason}"`));
    assert.doesNotMatch(faults[0]!, /面试|HR|紧张|第一件/);
    // The rules still find it by its own words.
    assert.match((await send('面试准备得差不多了', chat)).prompt.context[0], /参加面试/);
  }
  // A number that is on the list still counts next to one that is not.
  s.answer(() => ({ numbers: [9, 1] }));
  assert.match((await send(interview, chat)).prompt.context[0], /参加面试/);
});

test('118.1 · 按名字没找到的人和让它记住的事也能选中，规则已找到的不重复带', async t => {
  const { a, send, plans, picks, lists } = await setup(t);
  await a.query(
    sql`insert into manual_people(user_id,name,relation,aliases) select user_id,'林悦','sibling',array['悦悦'] from accounts`
  );
  await plans([['参加面试', 1]]);
  await send('记住我把老相机放在衣柜顶上');
  await a.query(sql`update turns set message_at='2026-12-23T17:30:00Z' where input like '记住我把%'`);
  const chat = await a.create();
  picks('林悦', '老相机');
  const { prompt, row } = await send('好想跟家里那位姑娘一起拍胶片', chat);
  assert.ok(lists.at(-1)!.titles.includes('林悦，兄弟姐妹，悦悦'), JSON.stringify(lists.at(-1)));
  assert.match(prompt.context[0], /用户说的可能是林悦（兄弟姐妹）。其他情况都不知道/);
  assert.match(prompt.context[1], /^用户在 2026-12-24 .*「我把老相机放在衣柜顶上」/);
  assert.deepEqual(
    plainKeys(row).map(key => key.split(':')[0]),
    ['person', 'note']
  );
  picks('林悦', '老相机');
  const again = await send('悦悦说想看看老相机', chat);
  assert.equal(plainKeys(again.row).length, 2);
  assert.equal(new Set(plainKeys(again.row)).size, 2);
  // A question that has nothing to do with the user is not worth asking about.
  const count = lists.length;
  await send('12 乘以 12 等于多少？', chat);
  await send('嗯嗯', chat);
  assert.equal(lists.length, count);
});
