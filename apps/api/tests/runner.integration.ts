import assert from 'node:assert/strict';
import test from 'node:test';
import { readyTurnUsers, sql } from '@meetmomo/momo-database';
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
