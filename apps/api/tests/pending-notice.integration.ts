import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pendingReview } from '@meetmomo/momo-contract';
import { asUser, sql } from '@meetmomo/momo-database';
import { claims, person, trait, understandingSetup } from './understanding-fixture.ts';

// MOMO-US-113: the chat page's notice is `pendingReview()` over GET /memory, the same list the memory page shows.
// These tests drive the real pipeline for all four kinds (106 events, 107 habits, 110 people, 111 traits) and check
// what the notice would read from the server at each step.
const all = { events: true, reflection: true, people: true, traits: true };
const lines = {
  event: '下周六要办摄影展',
  habit: '以后分享小事别总用问题结尾',
  person: '我姐林悦下个月搬去杭州',
  trait: '我上夜班三年了'
};
const kinds = ['event', 'habit', 'person', 'trait'] as const;

async function setup(t) {
  const s = await understandingSetup(t, all);
  s.script.set(lines.person, claims([person('我姐', '林悦', 'sibling', lines.person)]));
  s.script.set(lines.trait, claims([], [trait('routine', '夜班', 'stated_stable', lines.trait)]));
  // One message per kind, each in its own conversation so a source can be forgotten on its own.
  async function proposeAll(actor = s.a) {
    const ids = {} as Record<(typeof kinds)[number], string>;
    for (const kind of kinds) {
      const conversation = await actor.create();
      ids[kind] = conversation;
      await s.say(lines[kind], conversation, actor);
    }
    return ids;
  }
  // What the page shows under "changes to review", counted independently of the helper.
  const listed = async (actor = s.a) => (await s.candidates(actor)).filter(c => c.state === 'proposed');
  const notice = async (actor = s.a) => pendingReview(await s.candidates(actor));
  return { ...s, proposeAll, listed, notice };
}

test('113.1,3 · 四类候选各自计数，普通回复先于后台，处理一类不影响其他类，另一账号不受影响', async t => {
  const { a, b, send, work, notice, listed, act, candidates } = await setup(t);
  // The ordinary reply is committed before any background work, and nothing is waiting yet.
  const first = await send(lines.event, await a.create());
  assert.equal(first.reply.kind, 'normal');
  assert.equal((await notice()).total, 0);
  assert.ok(first.job);
  await work(first.job);
  assert.deepEqual((await notice()).kinds.event.count, 1);
  for (const kind of ['habit', 'person', 'trait'] as const) {
    const sent = await send(lines[kind], await a.create());
    assert.equal(sent.reply.kind, 'normal');
    await work(sent.job);
  }
  const review = await notice();
  assert.equal(review.total, 4);
  for (const kind of kinds) assert.equal(review.kinds[kind].count, 1, kind);
  // The count equals what the memory page lists, and the notice leads to the newest item of each kind.
  const pending = await listed();
  assert.equal(pending.length, review.total);
  for (const kind of kinds) assert.equal(review.kinds[kind].first, pending.find(c => c.kind === kind).id);
  // The notice carries ids and counts only: nothing of what a suggestion says.
  assert.doesNotMatch(JSON.stringify(review), /摄影展|林悦|夜班|问题结尾/);
  // Another account sees nothing of it.
  assert.equal((await notice(b)).total, 0);
  // Handle one kind at a time: reject the event, confirm the person.
  assert.equal(
    (
      await act(
        pending.find(c => c.kind === 'event'),
        'reject'
      )
    ).status,
    200
  );
  let now = await notice();
  assert.deepEqual([now.total, now.kinds.event.count, now.kinds.habit.count, now.kinds.person.count], [3, 0, 1, 1]);
  assert.equal(
    (
      await act(
        pending.find(c => c.kind === 'person'),
        'confirm'
      )
    ).status,
    200
  );
  now = await notice();
  assert.deepEqual(
    kinds.map(kind => now.kinds[kind].count),
    [0, 1, 0, 1]
  );
  for (const c of await listed()) assert.equal((await act(c, 'confirm')).status, 200);
  assert.equal((await notice()).total, 0);
  assert.equal((await listed()).length, 0);
  // Decided items stay in the list as history but never count.
  assert.ok((await candidates()).length >= 3);
});

test('113.4 · 不处理也不自动改变：隔天新开会话候选仍待确认且不被使用，数量不变，没有倒计时', async t => {
  const { a, clock, send, work, proposeAll, notice, listed, act, prompts } = await setup(t);
  await proposeAll();
  const before = await notice();
  assert.equal(before.total, 4);
  const [event] = (await listed()).filter(c => c.kind === 'event');
  // A day later, a new conversation, more chatting: the suggestions are still waiting and still not used.
  clock.setTime(clock.getTime() + 24 * 3_600_000);
  const next = await send('摄影展的场地终于定了', await a.create());
  await work(next.job);
  assert.deepEqual(next.prompt.context, []);
  assert.equal(next.prompt.questions, undefined);
  assert.equal(prompts.at(-1).context.length, 0);
  const after = await notice();
  assert.deepEqual(after, before);
  // Nothing was decided on the user's behalf and nothing expired by itself.
  const [still] = (await listed()).filter(c => c.id === event.id);
  assert.equal(still.state, 'proposed');
  assert.equal(still.revision, event.revision);
  assert.deepEqual(await a.query(sql`select count(*)::int as n from memory_items where state='proposed'`), [{ n: 4 }]);
  // The plan is asked about until its day is over. Then the notice leaves it out, and it is still there to be refused.
  clock.setTime(Date.parse(`${event.proposal.date}T12:00:00Z`));
  assert.equal((await notice()).total, 4);
  clock.setTime(clock.getTime() + 24 * 3_600_000);
  assert.deepEqual((await notice()).kinds.event, { count: 0, first: null });
  assert.equal((await notice()).total, 3);
  const [over] = (await listed()).filter(c => c.id === event.id);
  assert.deepEqual([over.state, over.expired, over.revision], ['proposed', true, event.revision]);
  assert.equal((await act(over, 'reject')).status, 200);
});

test('113.5 · 关闭对应开关后该类候选和计数一起消失，其他类和另一账号不变', async t => {
  const { a, b, proposeAll, notice } = await setup(t);
  await proposeAll();
  await proposeAll(b);
  assert.equal((await notice()).total, 4);
  const switches = [
    ['events', 'event'],
    ['reflection', 'habit'],
    ['people', 'person'],
    ['traits', 'trait']
  ] as const;
  let left = 4;
  for (const [name, kind] of switches) {
    assert.equal((await a.request('/memory/features', 'PUT', { [name]: false })).status, 204);
    const review = await notice();
    assert.equal(review.kinds[kind].count, 0, kind);
    assert.equal(review.kinds[kind].first, null);
    assert.equal(review.total, --left);
    // The other account still has all four.
    assert.equal((await notice(b)).total, 4);
  }
  assert.equal((await notice()).total, 0);
});

test('113.5 · 忘记来源会话后对应候选和计数消失，其他来源和另一账号不变', async t => {
  const { a, b, proposeAll, notice } = await setup(t);
  const sources = await proposeAll();
  await proposeAll(b);
  assert.equal((await a.request(`/conversations/${sources.person}`, 'DELETE')).status, 204);
  let review = await notice();
  assert.equal(review.kinds.person.count, 0);
  assert.equal(review.total, 3);
  assert.equal((await a.request(`/conversations/${sources.trait}`, 'DELETE')).status, 204);
  review = await notice();
  assert.deepEqual(
    kinds.map(kind => review.kinds[kind].count),
    [1, 1, 0, 0]
  );
  assert.equal((await notice(b)).total, 4);
});

test('113.5 · 关闭记忆或删除全部数据后候选和计数消失，旧页面再取也为空，另一账号不变', async t => {
  const { a, b, proposeAll, notice } = await setup(t);
  await proposeAll();
  await proposeAll(b);
  // Memory off: the list is empty at once, and an old page asking again gets nothing.
  assert.equal((await a.request('/memory', 'PUT', { enabled: false })).status, 204);
  assert.equal((await notice()).total, 0);
  assert.deepEqual((await (await a.request('/memory')).json()).candidates, []);
  assert.equal((await notice(b)).total, 4);
  // Back on: what was undecided before is not brought back by switching on.
  assert.equal((await a.request('/memory', 'PUT', { enabled: true })).status, 204);
  assert.equal((await notice()).total, 0);
  // Full deletion: no candidate rows remain for the account, the other account is untouched.
  await proposeAll();
  assert.equal((await notice()).total, 4);
  const { revision } = await (await a.request('/deletions/preview', 'POST', { key: 'all' })).json();
  assert.equal((await a.request('/deletions', 'POST', { key: 'all', revision })).status, 201);
  assert.deepEqual(await a.query(sql`select count(*)::int as n from memory_items where state='proposed'`), [{ n: 0 }]);
  assert.equal((await notice(b)).total, 4);
});

test('113.1 · 另一个页面正在读时，读记忆和渠道都不用等，记忆列表压缩以后才发', async t => {
  const { db, a, proposeAll } = await setup(t);
  await proposeAll();
  const held = Promise.withResolvers<void>();
  const done = Promise.withResolvers<void>();
  const reader = asUser(db, a.user, async tx => {
    await tx.execute(sql`select 1 from accounts where user_id=${a.user} for share`);
    held.resolve();
    await done.promise;
  });
  await held.promise;
  try {
    // It would wait until the two seconds of a statement are over and end in a 503.
    assert.equal((await a.request('/channels')).status, 200);
    const list = await a.request('/memory', 'GET', undefined, undefined, { 'Accept-Encoding': 'gzip' });
    assert.equal(list.status, 200);
    assert.equal(list.headers.get('content-encoding'), 'gzip');
    const plain = await (await a.request('/memory')).text();
    assert.ok((await list.arrayBuffer()).byteLength < plain.length / 2);
  } finally {
    done.resolve();
    await reader;
  }
});
