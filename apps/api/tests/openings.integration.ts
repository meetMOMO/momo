import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  asUser,
  buildExport,
  connect,
  finishJob,
  openingUsers,
  processJob,
  sql,
  takeJob
} from '@meetmomo/momo-database';
import { fixture } from './fixture.ts';
import { speakFirst } from '../dist/chat/openings.js';
import { createEngine } from '../dist/chat/engine.js';

const hour = 3_600_000;
const day = 24 * hour;
// Tuesday 2039-03-01, 10:00 in Shanghai. The interview is on Wednesday, and Thursday is the day to ask.
const start = Date.parse('2039-03-01T02:00:00Z');
const nine = Date.parse('2039-03-03T01:00:00Z');
const question = '昨天是你说的「面试」，顺利吗？';
type Setup = Awaited<ReturnType<typeof setup>>;

async function setup(t) {
  const f = await fixture(t);
  const { a, engine, provider } = f;
  const worker = connect(process.env.TEST_WORKER_URL);
  t.after(() => worker.$client.end());
  const clock = new Date(start);
  engine.clock = () => new Date(clock);
  engine.channels.greeting = true;
  // Answers like a real model: the conversation so far goes along, and a verdict is an object.
  provider.localModel = 'fixture';
  provider.review = async () => ({ approved: true });
  const prompts = [];
  provider.generate = async prompt => {
    prompts.push(prompt);
    return '听起来不容易。';
  };
  const turnOn = (enabled = true, timezone: string | null = 'Asia/Shanghai', actor = a) =>
    actor.request('/greeting', 'PUT', { enabled, timezone });
  const memory = (enabled: boolean) => a.request('/memory', 'PUT', { enabled });
  const events = (on: boolean) => a.request('/memory/features', 'PUT', { events: on });
  assert.equal((await memory(true)).status, 204);
  assert.equal((await events(true)).status, 204);
  assert.equal((await turnOn()).status, 204);
  const say = async (input: string, conversation = a.id, extra = {}) => {
    const res = await a.request(`/conversations/${conversation}/turns`, 'POST', {
      input,
      client_message_id: randomUUID(),
      ...extra
    });
    assert.equal(res.status, 202);
    const turn = await a.run();
    return { turn, prompt: prompts.at(-1), reply: (await a.history(conversation)).replies.at(-1) };
  };
  const candidates = async () => (await (await a.request('/memory')).json()).candidates;
  const act = (c, action: string, extra = {}) =>
    a.request(`/candidates/${c.id}/${action}`, 'POST', { revision: c.revision, ...extra });
  const plan = async (input = '我明天要面试') => {
    const { turn } = await say(input);
    const [job] = await a.query(sql`select id from outbox where reference=${turn.id} and operation='reflect'`);
    assert.ok(await processJob(worker, (await takeJob(worker, 3000, job.id))!, clock, async () => ''));
    const proposed = (await candidates()).find(c => c.source_no === turn.source_no);
    assert.equal((await act(proposed, 'confirm')).status, 200);
    return (await candidates()).find(c => c.id === proposed.id);
  };
  const channels = async () => (await a.request('/channels')).json();
  const inbox = async () => (await channels()).inbox;
  const results = async () =>
    (await a.query(sql`select result from greetings where trigger='event' order by created_at,result`)).map(
      row => row.result
    );
  const forget = async (source: number) => {
    const ask = { key: 'city', extras: [source] };
    const { revision } = await (await a.request('/deletions/preview', 'POST', ask)).json();
    assert.equal((await a.request('/deletions', 'POST', { ...ask, revision })).status, 201);
  };
  const file = async () => {
    const { id } = await (await a.request('/exports', 'POST')).json();
    const [job] = await a.query(sql`select id from outbox where reference=${id}`);
    assert.ok(
      await finishJob(worker, (await takeJob(worker, 3000, job.id))!, tx => buildExport(tx, id, new Date(clock)))
    );
    return (await a.request(`/exports/${id}`)).json();
  };
  return {
    ...f,
    worker,
    clock,
    prompts,
    turnOn,
    memory,
    events,
    say,
    candidates,
    act,
    plan,
    channels,
    inbox,
    results,
    forget,
    file,
    at: (time: number) => clock.setTime(time),
    speak: (hook?: () => Promise<void>) => speakFirst(engine, a.user, hook)
  };
}

test('308.1 · 第二天 09:00 到 20:00 才问，只有一句，时区未知不问', async t => {
  const { at, speak, plan, inbox, db, a, clock, turnOn, results } = await setup(t);
  await plan();
  for (const [time, expected] of [
    ['2039-03-02T12:00:00Z', false],
    ['2039-03-03T00:59:59Z', false]
  ] as const) {
    at(Date.parse(time));
    assert.equal(await speak(), expected, time);
  }
  assert.deepEqual(await results(), []);
  at(nine);
  assert.ok((await openingUsers(db, clock)).includes(a.user));
  // Nobody knows what time it is there, so nothing is decided about it either.
  await a.query(sql`update accounts set timezone=null`);
  assert.equal(await speak(), false);
  await a.query(sql`update accounts set timezone='Nowhere/Nothing'`);
  assert.equal(await speak(), false);
  assert.deepEqual(await results(), []);
  await turnOn();
  assert.equal(await speak(), true);
  const [asked, ...rest] = await inbox();
  assert.deepEqual(rest, []);
  assert.deepEqual([asked.body, asked.read_at], [question, null]);
  // Having seen it is no answer.
  assert.equal((await a.request(`/greeting/${asked.id}/read`, 'POST')).status, 204);
  assert.equal((await inbox())[0].read_at, asked.sent_at);
  assert.equal(await speak(), false);
  assert.ok(!(await openingUsers(db, clock)).includes(a.user));
  // Two days later it still says which day it was.
  at(nine + day);
  assert.equal((await inbox())[0].body, '3月2日是你说的「面试」，顺利吗？');
});

for (const [time, shown] of [
  ['2039-03-03T11:59:59Z', true],
  ['2039-03-03T12:00:00Z', false]
] as const)
  test(`308.1 · 当天 ${shown ? '19:59 还能问' : '20:00 起作废'}`, async t => {
    const { at, speak, plan, results } = await setup(t);
    await plan();
    at(Date.parse(time));
    assert.equal(await speak(), shown);
    assert.deepEqual(await results(), [shown ? null : 'late']);
    at(Date.parse(time) + day);
    assert.equal(await speak(), false);
  });

test('308.1 · 同一天几件只问最近确认的，过后才确认的不问', async t => {
  const { at, speak, plan, inbox, results } = await setup(t);
  await plan('我明天要面试');
  at(start + hour);
  await plan('我明天要交报告');
  // Said on the evening after it, about yesterday: nothing is left to ask.
  at(nine);
  assert.equal(await speak(), true);
  assert.equal((await inbox())[0].body, '昨天你要「交报告」，后来怎么样？');
  assert.deepEqual((await results()).sort(), ['another', null].sort());
});

test('308.1 · 安排当天以后才确认的不问', async t => {
  const { at, speak, a, say, worker, clock, candidates, act, results } = await setup(t);
  const { turn } = await say('我明天要面试');
  const [job] = await a.query(sql`select id from outbox where reference=${turn.id} and operation='reflect'`);
  await processJob(worker, (await takeJob(worker, 3000, job.id))!, clock, async () => '');
  at(Date.parse('2039-03-02T17:00:00Z'));
  assert.equal((await act((await candidates())[0], 'confirm')).status, 200);
  at(nine);
  assert.equal(await speak(), false);
  assert.deepEqual(await results(), ['late']);
});

const switches = (s: Setup) => ({
  开关: (on: boolean) => s.turnOn(on),
  长期记忆: (on: boolean) => s.memory(on),
  安排: (on: boolean) => s.events(on)
});
for (const name of ['开关', '长期记忆', '安排'] as const) {
  test(`308.2 · 到期时${name}关着就不问，当天重新打开也不补问`, async t => {
    const s = await setup(t);
    const set = switches(s)[name];
    await s.plan();
    assert.equal((await set(false)).status, 204);
    s.at(nine);
    assert.equal(await s.speak(), false);
    s.at(nine + hour);
    assert.equal((await set(true)).status, 204);
    assert.equal(await s.speak(), false);
    s.at(nine + 5 * hour);
    assert.equal(await s.speak(), false);
    assert.deepEqual(await s.inbox(), []);
    assert.deepEqual(await s.results(), [name === '开关' ? 'consent' : 'memory']);
  });
  test(`308.2 · 已经出现的一句，关掉${name}就消失，重新打开不回来`, async t => {
    const s = await setup(t);
    const set = switches(s)[name];
    await s.plan();
    s.at(nine);
    assert.equal(await s.speak(), true);
    assert.equal((await s.inbox()).length, 1);
    assert.equal((await set(false)).status, 204);
    assert.deepEqual(await s.inbox(), []);
    assert.equal((await set(true)).status, 204);
    assert.deepEqual(await s.inbox(), []);
    assert.equal(await s.speak(), false);
    assert.deepEqual(await s.results(), ['withdrawn']);
  });
}

// A change of date that was proposed before the plan was over, and is confirmed only now.
const moved = async (s: Setup) => {
  const { turn } = await s.say('面试改到3月9日');
  const [job] = await s.a.query(sql`select id from outbox where reference=${turn.id} and operation='reflect'`);
  await processJob(s.worker, (await takeJob(s.worker, 3000, job.id))!, s.clock, async () => '');
  return (await s.candidates()).find(c => c.source_no === turn.source_no);
};
const meanwhile: Record<string, (s: Setup, plan: any, change?: any) => Promise<unknown>> = {
  改期: async (s, _plan, change) => assert.equal((await s.act(change, 'confirm')).status, 200),
  结束: (s, plan) => s.act(plan, 'end'),
  撤回: (s, plan) => s.act(plan, 'withdraw'),
  忘记: (s, plan) => s.forget(plan.source_no),
  说话: s => s.say('你好'),
  危机: s => s.say('我不想活了'),
  停用账号: s => s.a.query(sql`update accounts set suspended_at=now()`),
  换时区: s => s.turnOn(true, 'Asia/Tokyo'),
  关掉再打开: async s => {
    await s.turnOn(false);
    await s.turnOn();
  },
  拖太久: async s => s.at(nine + 60_000)
};
// Said to be off before the day came, so there is nothing to ask about and nothing is written down either.
for (const action of ['withdraw', 'end'] as const)
  test(`308.3 · 到期前就${action === 'end' ? '结束' : '撤回'}的安排不问`, async t => {
    const s = await setup(t);
    assert.equal((await s.act(await s.plan(), action)).status, 200);
    s.at(nine);
    assert.ok(!(await openingUsers(s.engine.db, s.clock)).includes(s.a.user));
    assert.equal(await s.speak(), false);
    assert.deepEqual(await s.inbox(), []);
    assert.deepEqual(await s.results(), []);
  });
for (const [name, change] of Object.entries(meanwhile))
  test(`308.3 · 审核通过后、出现前${name}就作废`, async t => {
    const s = await setup(t);
    const plan = await s.plan();
    const other = name === '改期' ? await moved(s) : undefined;
    s.at(nine);
    let ran = false;
    const shown = await s.speak(async () => {
      ran = true;
      assert.deepEqual(await s.inbox(), []);
      await change(s, plan, other);
    });
    assert.ok(ran);
    assert.equal(shown, false);
    assert.deepEqual(await s.inbox(), []);
    assert.deepEqual(await s.a.query(sql`select id from greetings where sent_at is not null`), []);
    assert.deepEqual(await s.results(), ['changed']);
    assert.equal(await s.speak(), false);
  });

const broken = {
  不通过: { review: async () => ({ approved: false as const, reason: 'other' as const }), result: 'review' },
  '不通过（旧写法）': { review: async () => false, result: 'review' },
  出错: { review: () => Promise.reject(new Error('down')), result: 'fault' },
  超时: { review: () => new Promise<never>(() => {}), result: 'fault' }
};
for (const [name, { review, result }] of Object.entries(broken))
  test(`308.3 · 审核${name}就作废，不换一句再试`, async t => {
    const { plan, at, speak, provider, engine, inbox, results, a } = await setup(t);
    await plan();
    at(nine);
    engine.timeoutMs = 300;
    let asked = 0;
    provider.review = () => {
      asked++;
      return review() as Promise<boolean>;
    };
    assert.equal(await speak(), false);
    assert.equal(await speak(), false);
    assert.equal(asked, 1);
    assert.deepEqual(await inbox(), []);
    assert.deepEqual(await results(), [result]);
    assert.equal((await a.query(sql`select id from call_attempts where purpose='greeting'`)).length, 1);
  });

test('308.3 · 没有费用额度时不送审，也不算问过', async t => {
  const { plan, at, speak, provider, engine, results, a } = await setup(t);
  await plan();
  at(nine);
  engine.budget.features.greeting = 0;
  provider.review = async () => assert.fail('must not be asked');
  assert.equal(await speak(), false);
  assert.deepEqual(await results(), ['budget']);
  assert.deepEqual(await a.query(sql`select id from call_attempts where purpose='greeting'`), []);
});

for (const said of ['面试挂了', '今天被拒了好难受', '面试过啦'])
  test(`308.4 · 安排当天说过「${said}」就不再问`, async t => {
    const { plan, at, speak, say, results } = await setup(t);
    await plan();
    at(nine - 12 * hour);
    await say(said);
    at(nine);
    assert.equal(await speak(), false);
    assert.deepEqual(await results(), ['told']);
  });
test('308.4 · 说的是别的事，照样问。刚说过话先等两小时', async t => {
  const { plan, at, speak, say, results } = await setup(t);
  await plan();
  at(nine - hour);
  await say('早上好');
  at(nine);
  assert.equal(await speak(), false);
  assert.deepEqual(await results(), []);
  at(nine + hour - 1);
  assert.equal(await speak(), false);
  at(nine + hour);
  assert.equal(await speak(), true);
});

test('308.5 · 没回应就不再开口，说过话以后才有下一句，7 天内最多两句', async t => {
  const { plan, at, speak, say, inbox, results } = await setup(t);
  await plan('我3月2日要面试');
  await plan('我3月3日要交报告');
  await plan('我3月4日要搬家');
  await plan('我3月5日要办摄影展');
  at(nine);
  assert.equal(await speak(), true);
  at(nine + day);
  assert.equal(await speak(), false);
  at(nine + day + hour);
  await say('在忙别的');
  // What was dropped while nobody answered does not come back later that day.
  at(nine + day + 6 * hour);
  assert.equal(await speak(), false);
  at(nine + 2 * day);
  assert.equal(await speak(), true);
  // The newer one takes its place.
  assert.deepEqual(
    (await inbox()).map(({ body }) => body),
    ['昨天你要「搬家」，后来怎么样？']
  );
  await say('还行', undefined, { opening: (await inbox())[0].id });
  at(nine + 3 * day);
  assert.equal(await speak(), false);
  assert.deepEqual(await results(), ['ignored', 'unanswered', 'answered', 'quota']);
});

for (const [name, leave] of [
  ['收起', async () => {}],
  ['别再问这件', async (s: Setup) => s.a.request(`/greeting/${(await s.inbox())[0].id}/dismiss`, 'POST')]
] as const)
  test(`308.5 · 连续两句都没点「回复」（${name}），开关自己关掉，重新打开要用户来`, async t => {
    const s = await setup(t);
    await s.plan('我3月2日要面试');
    await s.plan('我3月6日要交报告');
    await s.plan('我3月20日要搬家');
    for (const when of [nine, nine + 4 * day]) {
      assert.equal((await s.channels()).greeting, true);
      s.at(when);
      assert.equal(await s.speak(), true);
      await leave(s);
      s.at(when + 3 * day);
      assert.ok(name === '别再问这件' || (await openingUsers(s.db, s.clock)).includes(s.a.user));
      assert.equal(await s.speak(), false);
      assert.deepEqual(await s.inbox(), []);
      if (when === nine) await s.say('你好');
    }
    const { greeting, quieted } = await s.channels();
    assert.deepEqual([greeting, quieted], [false, true]);
    s.at(nine + 18 * day);
    assert.equal(await s.speak(), false);
    assert.equal((await s.turnOn()).status, 204);
    const again = await s.channels();
    assert.deepEqual([again.greeting, again.quieted], [true, undefined]);
  });

test('308.5 · 危机以后暂停，只有用户自己能恢复，当天的不补问', async t => {
  const { plan, at, speak, say, results, channels, a } = await setup(t);
  await plan('我3月2日要面试');
  await plan('我3月8日要交报告');
  await say('我不想活了');
  assert.equal((await channels()).paused, true);
  at(nine);
  assert.equal(await speak(), false);
  assert.equal((await a.request('/greeting/resume', 'POST')).status, 204);
  at(nine + hour);
  assert.equal(await speak(), false);
  assert.deepEqual(await results(), ['paused']);
  at(nine + 6 * day);
  assert.equal(await speak(), true);
  // Needing help takes away the question that is there, too.
  await say('我不想活了');
  assert.deepEqual((await channels()).inbox, []);
  assert.equal((await a.request('/greeting/resume', 'POST')).status, 204);
  assert.deepEqual((await channels()).inbox, []);
});

test('308.6 · 忘记安排，问句和用到它的回答一起消失，库里从来没有问句', async t => {
  const s = await setup(t);
  const { a, say, inbox, file } = s;
  const plan = await s.plan();
  s.at(nine);
  assert.equal(await s.speak(), true);
  const [asked] = await inbox();
  const { reply } = await say('还行吧', a.id, { opening: asked.id });
  assert.equal(reply.asked, question);
  assert.deepEqual(await inbox(), []);
  const before = await file();
  assert.deepEqual(before.openings, [{ question, asked_at: asked.sent_at, answered: true }]);
  // Not in the row, and not in any other text that is stored about this account.
  const [row] = await a.query(sql`select to_jsonb(g) as g from greetings g`);
  assert.ok(!JSON.stringify(row).includes('面试'));
  assert.deepEqual(await a.query(sql`select 1 from turns where reply like '%顺利吗%' or input like '%顺利吗%'`), []);
  await s.forget(plan.source_no);
  const { replies } = await a.history();
  assert.ok(!JSON.stringify(replies).includes('面试'));
  assert.ok(!replies.some(({ reply_id }) => reply_id === reply.reply_id));
  const after = await file();
  assert.deepEqual(after.openings, []);
  assert.ok(!JSON.stringify(after).includes('面试'));
  assert.deepEqual(await a.query(sql`select item_id from greetings`), [{ item_id: null }]);
});
test('308.6 · 撤回或关掉长期记忆后不再显示问句，结束和改期不影响已经回复过的', async t => {
  const s = await setup(t);
  const plan = await s.plan();
  s.at(nine);
  await s.speak();
  const { reply } = await s.say('还行吧', undefined, { opening: (await s.inbox())[0].id });
  const shown = async () => (await s.a.history()).replies.find(({ reply_id }) => reply_id === reply.reply_id)?.asked;
  assert.equal(await shown(), question);
  await s.memory(false);
  assert.equal(await shown(), undefined);
  assert.deepEqual((await s.file()).openings, []);
  await s.memory(true);
  assert.equal(await shown(), question);
  const ended = await (await s.act(plan, 'end')).json();
  assert.equal(ended.state, 'ended');
  assert.equal(await shown(), question);
  await s.a.query(sql`update memory_items set state='withdrawn' where id=${plan.id}`);
  assert.equal(await shown(), undefined);
  assert.deepEqual((await s.file()).openings, []);
});
test('308.6 · 变化通知只说有变化，日志里没有问句', async t => {
  const s = await setup(t);
  const plan = await s.plan();
  const notice = async () => {
    const reader = (await s.a.request('/events')).body!.getReader();
    const { value } = await reader.read();
    await reader.cancel();
    return new TextDecoder().decode(value);
  };
  const before = await notice();
  s.at(nine);
  const logged: string[] = [];
  const write = process.stdout.write;
  process.stdout.write = ((chunk, ...rest) => {
    logged.push(String(chunk));
    return (write as any).call(process.stdout, chunk, ...rest);
  }) as typeof process.stdout.write;
  t.after(() => (process.stdout.write = write));
  assert.equal(await s.speak(), true);
  process.stdout.write = write;
  assert.ok(!logged.join('').includes('面试'));
  const asked = await notice();
  assert.match(asked, /event: account/);
  assert.notEqual(asked, before);
  await s.act(plan, 'end');
  const ended = await notice();
  assert.notEqual(ended, asked);
  for (const text of [before, asked, ended]) assert.doesNotMatch(text, /面试|顺利/);
});
for (const name of ['改期', '结束', '撤回', '忘记'] as const)
  test(`308.6 · 还没回复的一句，安排${name}后消失，不能再回复`, async t => {
    const s = await setup(t);
    const plan = await s.plan();
    const other = name === '改期' ? await moved(s) : undefined;
    s.at(nine);
    await s.speak();
    const [asked] = await s.inbox();
    await meanwhile[name]!(s, plan, other);
    assert.deepEqual(await s.inbox(), []);
    const { reply, prompt } = await s.say('还行吧', undefined, { opening: asked.id });
    assert.equal(reply.asked, undefined);
    assert.ok(!JSON.stringify(prompt.context).includes('面试'));
    assert.deepEqual(await s.a.query(sql`select greeting_id from turns where greeting_id is not null`), []);
  });

test('308.7 · 两个实例同时检查只出现一句，别人的编号不起作用', async t => {
  const s = await setup(t);
  const { a, b, engine, provider } = s;
  await s.plan();
  s.at(nine);
  const other = connect(process.env.DATABASE_URL);
  t.after(() => other.$client.end());
  const second = Object.assign(
    createEngine(other, provider, () => true),
    {
      clock: engine.clock,
      channels: { ...engine.channels }
    }
  );
  const all = await Promise.all([s.speak(), speakFirst(second, a.user), s.speak(), speakFirst(second, a.user)]);
  assert.deepEqual(all.filter(Boolean), [true]);
  const [asked] = await s.inbox();
  // Somebody else with the number learns nothing and changes nothing.
  await b.request('/memory', 'PUT', { enabled: true });
  assert.deepEqual((await (await b.request('/channels')).json()).inbox, []);
  assert.equal((await b.request(`/greeting/${asked.id}/dismiss`, 'POST')).status, 404);
  const sent = await b.request(`/conversations/${b.id}/turns`, 'POST', {
    input: '还行吧',
    client_message_id: randomUUID(),
    opening: asked.id
  });
  assert.equal(sent.status, 202);
  await b.run();
  const theirs = await b.history();
  assert.equal(theirs.replies.at(-1).asked, undefined);
  assert.deepEqual(await b.query(sql`select greeting_id from turns where greeting_id is not null`), []);
  assert.equal((await s.inbox()).length, 1);
});
test('308.7 · 同时检查和关掉开关，关掉以后看不到', async t => {
  const s = await setup(t);
  await s.plan();
  s.at(nine);
  await Promise.all([s.speak(), s.turnOn(false), s.speak()]);
  assert.deepEqual(await s.inbox(), []);
  await s.turnOn();
  assert.deepEqual(await s.inbox(), []);
  assert.equal(await s.speak(), false);
});

test('308.8 · 点了回复就接得住，接下来几轮也记得怎么答的，新话题不提', async t => {
  const s = await setup(t);
  const plan = await s.plan();
  const fresh = await s.a.create();
  s.at(nine);
  await s.speak();
  const [asked] = await s.inbox();
  const first = await s.say('还行吧', fresh, { opening: asked.id });
  const known = '你主动问过用户「面试」怎么样了。那是 2039-03-02 的安排，日子已经过了。只知道安排和日期。';
  // Apart from what is stored, so that “你还记得我面试的是哪家公司吗” still counts as unanswered (114).
  assert.deepEqual([first.prompt.context, first.prompt.opening.fact], [[], known]);
  // Momo's own words stand before the answer, so “还行吧” answers something.
  assert.equal(first.prompt.asked, question);
  assert.match(first.prompt.opening.rule, /用户这句话就是回答/);
  const key = `event:${plan.id}`;
  const keys = async id => (await s.a.query(sql`select used_keys from turns where id=${id}`))[0].used_keys;
  assert.ok((await keys(first.turn.id)).includes(key));
  for (let n = 1; n <= 6; n++) {
    const next = await s.say(n === 3 ? '他们问了我什么，你还记得吗' : `他们问得挺细的，第 ${n} 轮`, fresh);
    assert.equal(next.prompt.memoryNote, n === 3 ? 'asked' : undefined);
    assert.deepEqual([next.prompt.context, next.prompt.opening.fact], [[], known]);
    assert.equal(next.prompt.asked, undefined);
    assert.match(next.prompt.opening.rule, /用户已经回答过/);
    assert.deepEqual(
      next.prompt.history.map(({ asked }) => asked),
      [question, ...Array(n - 1).fill(undefined)]
    );
    assert.equal(next.prompt.history[0].input, '还行吧');
    assert.equal(next.prompt.history.length, n);
    assert.ok((await keys(next.turn.id)).includes(key));
    assert.equal(next.reply.asked, undefined);
  }
  // Out of reach after that, like every other reply that rested on a plan.
  const later = await s.say('中午吃什么好', fresh);
  assert.deepEqual([later.prompt.context, later.prompt.history, later.prompt.opening], [[], [], undefined]);
  // A reload shows the question before the answer.
  assert.equal((await s.a.history(fresh)).replies[0].asked, question);
});
test('308.8 · 隔天才回答的，问句写日期。只答「Great!」，用问句的语言回', async t => {
  const s = await setup(t);
  await s.plan();
  s.at(nine);
  await s.speak();
  const [asked] = await s.inbox();
  s.at(nine + day);
  const late = await s.say('还行吧', await s.a.create(), { opening: asked.id });
  assert.equal(late.prompt.asked, '3月2日是你说的「面试」，顺利吗？');
  assert.equal(late.prompt.language, 'zh-CN');

  const e = await setup(t);
  await e.plan('I have an interview tomorrow');
  e.at(nine);
  await e.speak();
  const [question] = await e.inbox();
  const { prompt } = await e.say('Great!', await e.a.create(), { opening: question.id });
  assert.equal(prompt.asked, 'You had “an interview” yesterday. Did it go well?');
  assert.equal(prompt.language, 'en');
});
test('308.8 · 日子过了以后，之前说「明天要面试」的不再发给模型，别的照旧', async t => {
  const s = await setup(t);
  const inputs = ({ prompt }) => prompt.history.map(({ input }) => input);
  await s.say('楼下的桂花开了');
  // Before the plan is confirmed. From then on a message that uses it is not carried along anyway.
  await s.say('一想到明天的面试就紧张');
  await s.say('面试要带简历吗');
  await s.plan();
  const before = ['楼下的桂花开了', '一想到明天的面试就紧张', '面试要带简历吗', '我明天要面试'];
  assert.deepEqual(inputs(await s.say('今晚早点睡')), before);
  s.at(nine);
  await s.speak();
  // The question stays unanswered. What the user says now has nothing to do with it.
  const ignored = await s.say('晚上吃什么好呢');
  assert.deepEqual(inputs(ignored), ['楼下的桂花开了', '面试要带简历吗', '今晚早点睡']);
  assert.deepEqual([ignored.prompt.context, ignored.prompt.opening], [[], undefined]);
  // The user still reads all of it.
  assert.ok((await s.a.history()).replies.some(({ input }) => input === '我明天要面试'));
});
test('308.8 · 没点回复直接说别的，不提那件安排', async t => {
  const s = await setup(t);
  await s.plan();
  s.at(nine);
  await s.speak();
  const { prompt, reply } = await s.say('中午吃什么好', await s.a.create());
  assert.deepEqual(prompt.context, []);
  assert.equal(reply.asked, undefined);
  assert.equal((await s.inbox()).length, 1);
});
test('308.8 · 同一条消息重发只回答一次', async t => {
  const s = await setup(t);
  await s.plan();
  s.at(nine);
  await s.speak();
  const [{ id: opening }] = await s.inbox();
  const body = { input: '还行吧', client_message_id: randomUUID(), opening };
  const send = () => s.a.request(`/conversations/${s.a.id}/turns`, 'POST', body);
  const [one, two] = [await (await send()).json(), await (await send()).json()];
  assert.equal(one.id, two.id);
  // Shown with the message while it waits for its reply.
  assert.equal((await s.a.history()).pending[0].asked, question);
  assert.deepEqual(await s.a.query(sql`select id from turns where greeting_id=${opening}`), [{ id: one.id }]);
  await s.a.run();
});

test('308.9 · 别再问这件只停这一件，3 天没理自动收起', async t => {
  const s = await setup(t);
  await s.plan('我3月2日要面试');
  await s.plan('我3月4日要交报告');
  s.at(nine);
  await s.speak();
  const [asked] = await s.inbox();
  assert.equal((await s.a.request(`/greeting/${asked.id}/dismiss`, 'POST')).status, 204);
  assert.equal((await s.a.request(`/greeting/${asked.id}/dismiss`, 'POST')).status, 404);
  assert.deepEqual(await s.inbox(), []);
  assert.equal((await s.channels()).greeting, true);
  await s.say('你好');
  s.at(nine + 2 * day);
  assert.equal(await s.speak(), true);
  s.at(nine + 5 * day - 1);
  assert.equal((await s.inbox()).length, 1);
  s.at(nine + 5 * day);
  assert.deepEqual(await s.inbox(), []);
});

test('308 · 默认关闭时没有入口，旧的开关不算数', async t => {
  const s = await setup(t);
  await s.plan();
  s.engine.channels.greeting = false;
  s.at(nine);
  assert.equal(await s.speak(), false);
  assert.equal((await s.turnOn()).status, 404);
  const { available, inbox } = await s.channels();
  assert.deepEqual([available.greeting, inbox], [false, []]);
  // Rows of MOMO-US-301 from before keep their own rule and are not shown.
  await asUser(s.db, s.a.user, tx =>
    tx.execute(sql`insert into greetings(user_id,source_no,consent_version,data_version,policy,created_at,sent_at,body)
      values(${s.a.user},1,1,1,'inbox-1',now(),now(),'旧的')`)
  );
  s.engine.channels.greeting = true;
  assert.deepEqual(await s.inbox(), []);
});
