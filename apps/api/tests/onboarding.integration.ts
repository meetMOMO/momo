import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { connect, processJob, sql, takeJob } from '@meetmomo/momo-database';
import { fixture } from './fixture.ts';

// MOMO-US-112 · first-run explanation of what Momo can remember. Thursday 2026-12-17, 10:00 in Shanghai.
const none = { reflection: false, events: false, people: false, traits: false };
const every = {
  memory: false,
  reflection: false,
  events: false,
  people: false,
  traits: false,
  greeting: false,
  speech: false
};

async function setup(t?) {
  const f = await fixture(t);
  const { a, b, engine, provider } = f;
  const worker = connect(process.env.TEST_WORKER_URL);
  t.after(() => worker.$client.end());
  const clock = new Date('2026-12-17T02:00:00Z');
  engine.clock = () => new Date(clock);
  const prompts = [];
  provider.generate = async prompt => {
    prompts.push(prompt);
    return prompt.context[0] ?? '普通回复';
  };
  for (const actor of [a, b]) await actor.query(sql`update accounts set timezone='Asia/Shanghai'`);
  const state = async (actor = a) => (await (await actor.request('/conversations')).json()).onboarding;
  const choose = (actor = a, memory = false, features = {}) =>
    actor.request('/onboarding', 'POST', { action: 'choose', memory, ...none, ...features });
  const skip = (actor = a) => actor.request('/onboarding', 'POST', { action: 'skip' });
  // The page names the message it just sent. The answer is { show }: true only for the one reminder.
  const hint = async (client, actor = a) => {
    const res = await actor.request('/onboarding/hint', 'POST', { client_message_id: client });
    assert.equal(res.status, 200);
    return (await res.json()).show as boolean;
  };
  // What the account row says, for every switch the explanation or the memory page can change.
  const switches = async (actor = a) =>
    (
      await actor.query(
        sql`select memory,reflection,events,people,traits,greeting,speech from accounts where user_id=${actor.user}`
      )
    )[0];
  const onboarding = async (actor = a) =>
    (
      await actor.query(sql`select onboarding,onboarding_at,memory_hint_at from accounts where user_id=${actor.user}`)
    )[0];
  async function send(text?, actor = a, conversation?) {
    conversation ??= actor.id;
    const client = randomUUID();
    const res = await actor.send(text, client, conversation);
    assert.equal(res.status, 202);
    const turn = await actor.run();
    const jobs = await actor.query(sql`select id,operation from outbox where reference=${turn.id} order by operation`);
    return { turn, client, jobs, prompt: prompts.at(-1) };
  }
  async function work(id?) {
    const job = await takeJob(worker, 3000, id);
    if (!job) return false;
    return processJob(worker, job, clock, async () => '');
  }
  const items = async (actor = a) =>
    actor.query(sql`select kind,key,state from memory_items where user_id=${actor.user} order by created_at,key`);
  const candidates = async (actor = a) => (await (await actor.request('/memory')).json()).candidates;
  return {
    ...f,
    worker,
    clock,
    prompts,
    state,
    choose,
    skip,
    hint,
    switches,
    onboarding,
    send,
    work,
    items,
    candidates
  };
}

test('112.1 · 新账号待说明，七个开关全部关闭，说明本身不改任何开关', async t => {
  const { a, state, switches, onboarding } = await setup(t);
  assert.equal(await state(), 'pending');
  assert.deepEqual(await switches(), every);
  assert.deepEqual((await onboarding()).onboarding, null);
  // Reading the account, the memory page and the channels never resolves or changes anything.
  for (const path of ['/conversations', '/memory', '/channels']) assert.equal((await a.request(path)).status, 200);
  assert.equal(await state(), 'pending');
  assert.deepEqual(await switches(), every);
});

test('112.1 · 不看完直接聊天：记为已跳过，开关不变，重复提交无副作用', async t => {
  const { a, state, skip, choose, switches, onboarding } = await setup(t);
  assert.equal((await skip()).status, 204);
  assert.equal(await state(), 'skipped');
  assert.deepEqual(await switches(), every);
  const first = await onboarding();
  assert.equal(first.onboarding, 'skipped');
  assert.ok(first.onboarding_at);
  // A second window skipping again keeps the first decision and its time.
  assert.equal((await skip()).status, 204);
  assert.deepEqual(await onboarding(), first);
  // The explanation is decided once. A stale window cannot turn anything on afterwards.
  assert.equal((await choose(a, true)).status, 409);
  assert.deepEqual(await switches(), every);
  assert.deepEqual(await onboarding(), first);
});

test('112.2 · 待说明时在记忆页开启长期记忆：即记为已选择，随后提交的说明表单得到 409 且不覆盖', async t => {
  const { a, state, switches, onboarding, choose } = await setup(t);
  assert.equal(await state(), 'pending');
  assert.equal((await a.request('/memory', 'PUT', { enabled: true })).status, 204);
  assert.equal((await a.request('/memory/features', 'PUT', { events: true })).status, 204);
  assert.deepEqual(await switches(), { ...every, memory: true, events: true });
  const row = await onboarding();
  assert.equal(row.onboarding, 'chosen');
  assert.ok(row.onboarding_at);
  assert.equal(await state(), 'done');
  // The first-run form, still open with everything unticked, is stale: it changes nothing.
  assert.equal((await choose(a, false)).status, 409);
  assert.deepEqual(await switches(), { ...every, memory: true, events: true });
  assert.deepEqual(await onboarding(), row);
});

test('112.2 · 待说明时在记忆页改试验项也算已选择；没有长期记忆时被拒绝的请求不改变状态', async t => {
  const { a, b, state, switches, choose } = await setup(t);
  // Refused for lack of memory: the explanation is still pending and nothing changed.
  assert.equal((await a.request('/memory/features', 'PUT', { events: true })).status, 409);
  assert.equal(await state(a), 'pending');
  assert.deepEqual(await switches(a), every);
  // A switch change that is accepted resolves it, and the form is stale.
  assert.equal((await a.request('/memory/features', 'PUT', { events: false })).status, 204);
  assert.equal(await state(a), 'done');
  assert.equal((await choose(a, true, { events: true })).status, 409);
  assert.deepEqual(await switches(a), every);
  // Switching memory off while pending resolves it too. Another account is unaffected.
  assert.equal((await b.request('/memory', 'PUT', { enabled: false })).status, 204);
  assert.equal(await state(b), 'done');
  assert.equal((await choose(b, true)).status, 409);
});

test('112.1,2 · 请求只接受逐项布尔值：问候和朗读不在其中，试验项需要长期记忆', async t => {
  const { a, skip, switches, state } = await setup(t);
  const post = body => a.request('/onboarding', 'POST', body);
  assert.equal((await post({ action: 'choose', memory: true, ...none, greeting: true })).status, 400);
  assert.equal((await post({ action: 'choose', memory: true, ...none, speech: true })).status, 400);
  assert.equal((await post({ action: 'choose', memory: true, reflection: true })).status, 400);
  assert.equal((await post({ action: 'choose', memory: true, ...none, events: 'yes' })).status, 400);
  assert.equal((await post({ action: 'choose', memory: false, ...none, events: true })).status, 400);
  assert.equal((await post({ action: 'skip', memory: true })).status, 400);
  assert.equal((await post({})).status, 400);
  assert.equal((await post({ action: 'choose' })).status, 400);
  // Nothing was recorded by the rejected requests.
  assert.equal(await state(), 'pending');
  assert.deepEqual(await switches(), every);
  assert.equal((await skip()).status, 204);
});

test('112.2 · 只开长期记忆：只有长期记忆生效，其余不读取、不提取、不写入，记忆页与选择一致', async t => {
  const { a, b, choose, switches, state, onboarding, send, work, items, candidates, prompts } = await setup(t);
  assert.equal((await choose(a, true)).status, 204);
  assert.equal(await state(), 'done');
  assert.equal((await onboarding()).onboarding, 'chosen');
  assert.deepEqual(await switches(), { ...every, memory: true });
  // The memory page reports exactly the selection.
  const page = await (await a.request('/memory')).json();
  assert.deepEqual(
    {
      enabled: page.enabled,
      reflection: page.reflection,
      events: page.events,
      people: page.people,
      traits: page.traits
    },
    { enabled: true, ...none }
  );
  // Facts are recorded. Plans, habits, people and traits in the same messages are not extracted.
  const fact = await send('我住在苏州，最近在找房');
  assert.deepEqual(
    fact.jobs.map(job => job.operation),
    ['memory']
  );
  const message = await send('下周六要办摄影展，我妈妈叫王芳，我晚上总是睡得很晚');
  assert.deepEqual(message.jobs, []);
  await send('我分享日常小事的时候，希望你少问几个问题');
  assert.deepEqual(await a.query(sql`select 1 from outbox where operation='reflect'`), []);
  assert.deepEqual(
    (await items()).map(item => item.kind),
    ['fact', 'fact']
  );
  assert.deepEqual(await candidates(), []);
  // Nothing from the unselected items reaches the model either.
  const context = prompts.at(-1).context.join('\n');
  assert.doesNotMatch(context, /摄影展|王芳|交流习惯|作息/);
  // A neighbour who chose the plans switch too does get a candidate from the same kind of message.
  assert.equal((await choose(b, true, { events: true })).status, 204);
  assert.deepEqual(await switches(b), { ...every, memory: true, events: true });
  const other = await send('下周六要办摄影展', b);
  const job = other.jobs.find(item => item.operation === 'reflect');
  assert.ok(job);
  assert.equal(await work(job.id), true);
  assert.equal((await candidates(b)).length, 1);
  assert.equal((await candidates(b))[0].kind, 'event');
  // The first account's switches did not move.
  assert.deepEqual(await switches(), { ...every, memory: true });
});

test('112.2 · 开启全部四个试验项时各自生效，只选的项有后台整理任务', async t => {
  const { a, choose, switches, send } = await setup(t);
  assert.equal((await choose(a, true, { events: true, people: true })).status, 204);
  assert.deepEqual(await switches(), { ...every, memory: true, events: true, people: true });
  const { jobs } = await send('下周六要办摄影展');
  assert.deepEqual(
    jobs.map(job => job.operation),
    ['reflect']
  );
  // The unselected switches stay off for the same message: only plans and people are looked at.
  assert.deepEqual(await switches(), { ...every, memory: true, events: true, people: true });
});

test('112.2 · 什么都不选就开始聊天：与跳过一样不记录，但记为已选择，不再提示', async t => {
  const { a, choose, switches, state, onboarding, hint, send, items } = await setup(t);
  assert.equal((await choose(a, false)).status, 204);
  assert.deepEqual(await switches(), every);
  assert.equal(await state(), 'done');
  assert.equal((await onboarding()).onboarding, 'chosen');
  const { jobs, client } = await send('我住在苏州，最近在找房');
  assert.deepEqual(jobs, []);
  assert.deepEqual(await items(), []);
  assert.equal(await hint(client), false);
});

test('112.3 · 跳过后说出可记住的事，只提示一次，不开启任何开关，也不存任何内容', async t => {
  const { a, skip, hint, state, switches, onboarding, send, items } = await setup(t);
  assert.equal((await skip()).status, 204);
  // Something Momo could not remember anyway does not use up the reminder.
  const small = await send('今天天气不错');
  assert.equal(await hint(small.client), false);
  assert.equal(await state(), 'skipped');
  // The reply is not affected and nothing is stored while the switches are off.
  const said = await send('我住在苏州，最近在找房');
  assert.deepEqual(said.jobs, []);
  assert.deepEqual(await items(), []);
  const reply = (await a.history()).replies.at(-1);
  assert.equal(reply.kind, 'normal');
  assert.ok(reply.reply);
  assert.equal(await state(), 'skipped');
  // One reminder: of two windows asking for the same message, one gets it. A repeat does not.
  const shown = await Promise.all([hint(said.client), hint(said.client)]);
  assert.deepEqual(shown.sort(), [false, true]);
  assert.equal(await hint(said.client), false);
  assert.equal(await state(), 'done');
  assert.deepEqual(await switches(), every);
  const row = await onboarding();
  assert.equal(row.onboarding, 'skipped');
  assert.ok(row.memory_hint_at);
  // More sayable things later do not bring it back, and it still stores nothing.
  const later = await send('我喜欢紫色');
  assert.equal(await hint(later.client), false);
  assert.deepEqual(await items(), []);
  assert.deepEqual(await switches(), every);
});

test('112.3 · 开启长期记忆后不再提示；别人的消息、不存在的消息都不会触发提示', async t => {
  const { a, b, skip, hint, state, send, onboarding } = await setup(t);
  assert.equal((await skip(a)).status, 204);
  assert.equal((await skip(b)).status, 204);
  const mine = await send('我住在苏州', a);
  const theirs = await send('我住在杭州', b);
  // A message of another account or one that does not exist cannot be used to claim the reminder.
  assert.equal(await hint(theirs.client, a), false);
  assert.equal(await hint(randomUUID(), a), false);
  assert.equal(await state(a), 'skipped');
  // Memory turned on by the user: no reminder at all. The time is closed (set) so the reminder cannot return later.
  assert.equal((await a.request('/memory', 'PUT', { enabled: true })).status, 204);
  assert.equal(await state(a), 'done');
  assert.equal(await hint(mine.client, a), false);
  assert.ok((await onboarding(a)).memory_hint_at);
  // The other account is unaffected and still gets its own reminder.
  assert.equal(await state(b), 'skipped');
  assert.equal(await hint(theirs.client, b), true);
});

test('112.3 · 跳过后开启过长期记忆，之后再关闭也不再提示', async t => {
  const { a, skip, hint, state, switches, onboarding, send } = await setup(t);
  assert.equal((await skip()).status, 204);
  assert.equal(await state(), 'skipped');
  assert.equal((await a.request('/memory', 'PUT', { enabled: true })).status, 204);
  assert.equal((await a.request('/memory', 'PUT', { enabled: false })).status, 204);
  // Memory is off again and nothing was ever claimed, but turning it on once ended the reminder for good.
  assert.deepEqual(await switches(), every);
  assert.equal(await state(), 'done');
  const said = await send('我住在苏州，最近在找房');
  assert.equal(await hint(said.client), false);
  assert.equal(await state(), 'done');
  assert.equal((await onboarding()).onboarding, 'skipped');
  // Turning it on twice or off and on again changes nothing about the closed reminder.
  const closed = (await onboarding()).memory_hint_at;
  assert.ok(closed);
  assert.equal((await a.request('/memory', 'PUT', { enabled: true })).status, 204);
  assert.deepEqual((await onboarding()).memory_hint_at, closed);
});

test('112.3 · 提示只发给跳过的账号：待说明、已选择、存量账号都得不到', async t => {
  const { a, b, hint, choose, state, switches, onboarding, send } = await setup(t);
  // Still to be shown: the explanation comes first.
  const first = await send('我住在苏州');
  assert.equal(await hint(first.client), false);
  assert.equal(await state(), 'pending');
  // Chosen, even with everything off.
  assert.equal((await choose(b, false)).status, 204);
  const second = await send('我住在苏州', b);
  assert.equal(await hint(second.client, b), false);
  // An account that predates the explanation is marked 'existing' by the migration and is never prompted.
  await a.query(sql`update accounts set onboarding='existing',onboarding_at=now() where user_id=${a.user}`);
  assert.equal(await state(), 'done');
  assert.equal(await hint(first.client), false);
  assert.deepEqual(await switches(), every);
  assert.equal((await onboarding()).memory_hint_at, null);
  // Malformed requests and unauthenticated callers are refused.
  assert.equal((await a.request('/onboarding/hint', 'POST', {})).status, 400);
  assert.equal((await a.request('/onboarding/hint', 'POST', { client_message_id: 'x' })).status, 400);
  assert.equal(
    (await a.request('/onboarding/hint', 'POST', { client_message_id: first.client, extra: 1 })).status,
    400
  );
  for (const [path, body] of [
    ['/onboarding', { action: 'skip' }],
    ['/onboarding/hint', { client_message_id: first.client }]
  ] as const) {
    assert.equal((await a.request(path, 'POST', body, 'momo_session=invalid')).status, 401);
  }
});

test('112.4 · 逐项撤回立即生效：关掉后不读取不写入，重新开启只处理新输入', async t => {
  const { a, choose, switches, send, items, candidates, work, prompts } = await setup(t);
  assert.equal((await choose(a, true, { events: true })).status, 204);
  // A confirmed plan is used in the next conversation.
  const proposed = await send('下周六要办摄影展');
  assert.equal(await work(proposed.jobs.find(job => job.operation === 'reflect').id), true);
  const [plan] = await candidates();
  assert.equal((await a.request(`/candidates/${plan.id}/confirm`, 'POST', { revision: plan.revision })).status, 200);
  const used = await send('摄影展的场地终于定了', a, await a.create());
  assert.match(prompts.at(-1).context.join('\n'), /摄影展/);
  // Revoke the plans switch. It takes effect for the very next message.
  assert.equal((await a.request('/memory/features', 'PUT', { events: false })).status, 204);
  assert.deepEqual(await switches(), { ...every, memory: true });
  const off = await send('摄影展的场地终于定了', a, await a.create());
  assert.doesNotMatch(prompts.at(-1).context.join('\n'), /摄影展/);
  assert.deepEqual(off.jobs, []);
  // A plan said while it is off is not collected later, even after switching it back on.
  const missed = await send('下个月五号要去杭州出差');
  assert.deepEqual(missed.jobs, []);
  assert.equal((await a.request('/memory/features', 'PUT', { events: true })).status, 204);
  // Run what was queued while it was still on (by id: the queue is shared with other tests). Nothing was queued for the message sent while it was off.
  for (const job of used.jobs) await work(job.id);
  assert.equal((await candidates()).filter(item => JSON.stringify(item.proposal ?? {}).includes('杭州')).length, 0);
  assert.equal((await candidates()).filter(item => item.state === 'proposed').length, 0);
  assert.deepEqual(
    (await items()).filter(item => item.kind === 'event').map(item => item.state),
    ['confirmed']
  );
  // New input after re-enabling is processed again.
  const fresh = await send('下周六要去看电影');
  const job = fresh.jobs.find(item => item.operation === 'reflect');
  assert.ok(job);
  assert.equal(await work(job.id), true);
  assert.equal((await candidates()).filter(item => item.state === 'proposed').length, 1);
});

test('112.4 · 长期记忆撤回后立即停止读取和写入，重新开启不补采关闭期间的消息', async t => {
  const { a, choose, switches, send, items, prompts } = await setup(t);
  assert.equal((await choose(a, true, { events: true, people: true })).status, 204);
  await send('我住在苏州');
  const facts = async () =>
    (await items()).filter(item => item.kind === 'fact').map(item => `${item.key}:${item.state}`);
  assert.equal((await facts()).length, 1);
  await send('我住在苏州吗', a, await a.create());
  assert.match(prompts.at(-1).context.join('\n'), /苏州/);
  // Turn long-term memory off: reading stops at once, and so do writing and the dependent switches.
  assert.equal((await a.request('/memory', 'PUT', { enabled: false })).status, 204);
  assert.equal((await switches()).memory, false);
  const off = await send('我搬到杭州了', a, await a.create());
  assert.deepEqual(off.jobs, []);
  const asked = await send('我住在哪里', a, await a.create());
  assert.doesNotMatch(prompts.at(-1).context.join('\n'), /苏州|杭州/);
  assert.deepEqual(asked.jobs, []);
  const before = await facts();
  // Turn it back on: only new input counts. The message from the off period is not collected.
  assert.equal((await a.request('/memory', 'PUT', { enabled: true })).status, 204);
  assert.deepEqual(await facts(), before);
  assert.deepEqual(await a.query(sql`select 1 from outbox where operation='memory' and state='queued'`), []);
  assert.equal((await switches()).events, true);
  const fresh = await send('我现在住在上海');
  assert.ok(fresh.jobs.some(job => job.operation === 'memory'));
  const keys = (
    await a.query(sql`select value from memory_items where kind='fact' and key='city' order by created_at`)
  ).map(row => row.value);
  assert.ok(!keys.includes('杭州'));
});

test('112 · 删除全部数据后清除说明状态，旧账号不能再读取或记录', async t => {
  const { a, skip, hint, send } = await setup(t);
  assert.equal((await skip()).status, 204);
  assert.equal(await hint((await send('我住在苏州')).client), true);
  const preview = await (await a.request('/deletions/preview', 'POST', { key: 'all' })).json();
  assert.equal((await a.request('/deletions', 'POST', { key: 'all', revision: preview.revision })).status, 201);
  const row = (
    await a.query(sql`select onboarding,onboarding_at,memory_hint_at from accounts where user_id=${a.user}`)
  )[0];
  assert.deepEqual({ ...row }, { onboarding: null, onboarding_at: null, memory_hint_at: null });
  assert.equal((await a.request('/onboarding/hint', 'POST', { client_message_id: randomUUID() })).status, 401);
});
