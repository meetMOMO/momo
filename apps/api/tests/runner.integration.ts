import assert from 'node:assert/strict';
import test from 'node:test';
import { messages, support } from '@meetmomo/momo-core';
import { readyTurnUsers, sql } from '@meetmomo/momo-database';
import { captureLog } from '@meetmomo/momo-probe/log';
import { fixture } from './fixture.ts';

// Other test files run against the same database at the same time and may leave pending turns behind.
// This file's turns are backdated so they sort first, and assertions only look at this file's accounts.
async function ready(db?, ...users) {
  const found = await readyTurnUsers(db, 200);
  return users.filter(user => found.includes(user));
}
const backdate = (actor?, day?) =>
  actor.query(sql`update turns set received_at=${`2000-01-0${day}T00:00:00Z`}::timestamptz where state<>'committed'`);

test('ready_turn_users lists an account only while it has a claimable turn', async t => {
  const { db, a, b } = await fixture(t);
  assert.deepEqual(await ready(db, a.user, b.user), []);

  assert.equal((await a.send('排队中')).status, 202);
  await backdate(a, 1);
  assert.deepEqual(await ready(db, a.user, b.user), [a.user]);

  // A held lease belongs to its runner. Nobody else is woken for it.
  const turn = await a.next();
  assert.ok(turn);
  assert.deepEqual(await ready(db, a.user), []);

  // An expired lease is claimable again, for example after a crash or restart.
  await a.query(sql`update turns set lease_until=clock_timestamp()-interval '1 second' where id=${turn.id}`);
  assert.deepEqual(await ready(db, a.user), [a.user]);

  // A removed conversation never wakes a runner.
  assert.equal((await a.request(`/conversations/${a.id}`, 'DELETE')).status, 204);
  assert.deepEqual(await ready(db, a.user), []);
});

test('ready_turn_users skips a turn waiting behind a paused one and returns identifiers only', async t => {
  const { db, a } = await fixture(t);
  assert.equal((await a.send('第一条')).status, 202);
  const first = await a.next();
  await a.query(sql`update turns set state='paused',lease_until=null where id=${first.id}`);
  assert.equal((await a.send('第二条')).status, 202);
  await backdate(a, 2);
  // The second turn keeps conversation order behind the paused one, so there is nothing to claim yet.
  assert.deepEqual(await ready(db, a.user), []);
  assert.equal(await a.next(), undefined);

  const [row] = (await db.execute(sql`select * from ready_turn_users(1) as u`)).rows;
  assert.deepEqual(row === undefined ? [] : Object.keys(row), row === undefined ? [] : ['u']);
});

// What a restart or a runner that is too slow leaves behind: the message is there to be claimed again.
const runOut = (actor?, turn?) =>
  actor.query(sql`update turns set lease_until=clock_timestamp()-interval '1 second' where id=${turn.id}`);
const failures = async (actor?, turn?) =>
  (await actor.query(sql`select failures,state from turns where id=${turn.id}`))[0];

test('412.9 · 一条消息每次都意外出错：第三次以后明说没能回复，后面那条照常回答；重启和租约到期不算次数', async t => {
  const { a, engine } = await fixture(t);
  const broken = '这一句每次都出错';
  await a.send(broken);
  await a.send('后面的这一句');
  let slow = false;
  engine.skills = {
    answer: async (_, input) => {
      if (slow) await runOut(a, turn);
      if (input === broken) throw Object.assign(new Error(input), { code: 'BROKEN' });
    }
  } as any;
  const lines: string[] = [];
  t.after(captureLog((_, line) => lines.push(line)));

  let turn = await a.next();
  for (let i = 0; i < 4; i++) {
    await runOut(a, turn);
    turn = await a.next();
  }
  assert.equal(turn!.claim_no, 5);
  assert.deepEqual(await failures(a, turn), { failures: 0, state: 'processing' });
  for (const tried of [1, 2]) {
    await assert.rejects(a.run(turn), { code: 'BROKEN' });
    assert.deepEqual(await failures(a, turn), { failures: tried, state: 'processing' });
    // Nobody else gets a turn until this one is over.
    assert.equal(await a.next(), undefined);
    await runOut(a, turn);
    turn = await a.next();
    assert.equal(turn!.input, broken);
  }
  // It took longer than it may. That is not the message's fault either.
  slow = true;
  await assert.rejects(a.run(turn), { code: 'BROKEN' });
  slow = false;
  assert.equal((await failures(a, turn)).failures, 2);
  await a.run();
  await a.run();
  const { replies, pending } = await a.history();
  assert.deepEqual(
    replies.map(({ input, reply, kind }) => [input, reply, kind]),
    [
      [broken, messages['zh-CN'].unavailable, 'safe'],
      ['后面的这一句', 'fixture-warm', 'normal']
    ]
  );
  assert.deepEqual(pending, []);
  const given = lines.filter(line => line.includes('turn_given_up'));
  assert.equal(given.length, 1);
  assert.match(given[0]!, /Error:BROKEN/);
  assert.ok(!lines.join().includes(broken));
});

test('412.9、002 · 求助的消息存不下来时一直再试，最后给的是求助信息，不会变成「没能回复」', async t => {
  const { a, b, engine, provider } = await fixture(t);
  // One that says so itself, and one where the review of the draft finds it.
  await a.send('我不想活了');
  await b.send('今天很难');
  let first = await a.next();
  let second = await b.next();
  assert.deepEqual([first!.kind, second!.kind], ['crisis', 'normal']);
  let broken = true;
  const admit = engine.admit;
  engine.admit = user => {
    if (broken) throw new Error('not stored');
    return admit(user);
  };
  provider.review = async () => {
    broken = true;
    return { approved: false, reason: 'self_harm' };
  };
  for (let i = 0; i < 5; i++) {
    broken = true;
    await assert.rejects(a.run(first), /not stored/);
    broken = false;
    await assert.rejects(b.run(second), /not stored/);
    await runOut(a, first);
    await runOut(b, second);
    [first, second] = [await a.next(), await b.next()];
  }
  assert.equal((await failures(a, first)).failures, 0);
  assert.equal((await failures(b, second)).failures, 0);
  provider.review = async () => ({ approved: false, reason: 'self_harm' });
  broken = false;
  await a.run(first);
  await b.run(second);
  for (const [who, region] of [
    [a, 'US'],
    [b, 'unknown']
  ] as const) {
    const [reply] = (await who.history()).replies;
    assert.deepEqual([reply.kind, reply.reply], ['crisis', support(region)]);
  }
});
