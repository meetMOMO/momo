import assert from 'node:assert/strict';
import test from 'node:test';
import { connect, latencyHealth, sql } from '@meetmomo/momo-database';
import { fixture } from './fixture.ts';

test('a committed turn records its stage durations, and latency_health aggregates them without content', async t => {
  const { a } = await fixture(t);
  const worker = connect(process.env.TEST_WORKER_URL);
  t.after(() => worker.$client.end());
  const before = await latencyHealth(worker, 900);

  assert.equal((await a.send('今天有点累')).status, 202);
  await a.run();
  const [row] = await a.query(sql`select state,kind,timings from turns`);
  assert.equal(row.state, 'committed');
  assert.equal(row.kind, 'normal');
  for (const stage of ['screen', 'queue', 'context', 'intent', 'generation', 'review'])
    assert.ok(Number.isInteger(row.timings[stage]) && row.timings[stage] >= 0, stage);
  assert.equal(row.timings.attempts, 1);
  assert.deepEqual(Object.keys(row.timings).sort(), [
    'attempts',
    'context',
    'generation',
    'intent',
    'queue',
    'review',
    'screen'
  ]);

  const after = await latencyHealth(worker, 900);
  assert.equal(after.count, before.count + 1);
  assert.ok(after.p95Ms >= 0 && after.p50Ms <= after.p95Ms);
  // Always listed: 0 where nobody was asked, as in this turn (MOMO-US-118).
  assert.deepEqual(Object.keys(after.stagesP95).sort(), [
    'context',
    'generation',
    'intent',
    'queue',
    'recall',
    'review',
    'screen'
  ]);
});

test('a retried registration keeps its first screen time and a removed turn drops out of the aggregate', async t => {
  const { a } = await fixture(t);
  const worker = connect(process.env.TEST_WORKER_URL);
  t.after(() => worker.$client.end());
  const before = await latencyHealth(worker, 900);
  const client = crypto.randomUUID();
  assert.equal((await a.send('重复发送', client)).status, 202);
  const [first] = await a.query(sql`select timings from turns`);
  assert.equal((await a.send('重复发送', client)).status, 202);
  const [again] = await a.query(sql`select timings from turns`);
  assert.deepEqual(again.timings, first.timings);

  await a.run();
  assert.equal((await latencyHealth(worker, 900)).count, before.count + 1);
  assert.equal((await a.request(`/conversations/${a.id}`, 'DELETE')).status, 204);
  const [removed] = await a.query(sql`select state from turns`);
  assert.equal(removed.state, 'removed');
  assert.equal((await latencyHealth(worker, 900)).count, before.count);
});
