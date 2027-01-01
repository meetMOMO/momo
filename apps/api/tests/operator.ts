import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { connect, sql, queueHealth } from '@meetmomo/momo-database';
import { version } from '@meetmomo/momo-core';
import { fixture } from './fixture.ts';

test('102.5 / 105.3 · 补记的生效日不提前触发超时告警或清理', async t => {
  const { a } = await fixture(t);
  const worker = connect(process.env.TEST_WORKER_URL);
  t.after(() => worker.$client.end());
  await a.query(sql`update accounts set timezone='Asia/Shanghai'`);
  assert.equal((await a.request('/memory', 'PUT', { enabled: true })).status, 204);
  const prior = (await queueHealth(worker)).corrections;
  await a.send('我前天搬到杭州了');
  await a.run();
  const sweep = async () => {
    await worker.execute(sql`select maintain_retention()`);
    const [row] = await a.query(sql`select state from memory_items where kind='fact'`);
    return row.state;
  };
  assert.equal((await queueHealth(worker)).corrections, prior);
  assert.equal(await sweep(), 'pending');
  await a.query(sql`update memory_items set created_at=now()-interval '25 hours' where kind='fact'`);
  assert.equal((await queueHealth(worker)).corrections, prior + 1);
  assert.equal(await sweep(), 'blocked');
  await a.query(sql`update turns set received_at=now()-interval '91 days'`);
  await sweep();
  assert.deepEqual(await a.query(sql`select state,message_at,received_timezone from turns`), [
    { state: 'removed', message_at: null, received_timezone: null }
  ]);
});

for (const mode of ['failure', 'timeout', 'acknowledged'])
  test(`002.3 · operator-only synthetic disposition after ${mode}`, async t => {
    const { a, engine, provider } = await fixture(t);
    const operator = connect(process.env.TEST_OPERATOR_URL);
    const worker = connect(process.env.TEST_WORKER_URL);
    t.after(() => Promise.all([worker.$client.end(), operator.$client.end()]));
    // The count covers everybody, and a case joins it once it is a minute old. Count the ones from before now.
    const age = () =>
      operator.execute(sql`update safety_cases set created_at=created_at-interval '1 minute' where status<>'reviewed'`);
    await age();
    const prior = await queueHealth(worker);
    engine.timeoutMs = 50;
    if (mode === 'failure')
      provider.escalate = () => {
        throw Error('offline');
      };
    if (mode === 'timeout') provider.escalate = () => new Promise(() => {});
    await a.send('今天不想活了');
    const { id } = await a.run();
    const ack = mode === 'acknowledged';
    const expected = ack ? 'received' : 'needs_review';
    const current = async () =>
      (await operator.execute(sql`select * from safety_ops.open_cases where case_id=${id}`)).rows[0];
    for (let i = 0; i < 50 && (await current()).status === 'pending'; i++) await wait(20);
    const open = await current();
    assert.equal(open.status, expected);
    assert.equal(open.failed_delivery, !ack);
    // A notice that arrived does not mean that somebody took the case (MOMO-US-506).
    await age();
    assert.equal((await queueHealth(worker)).escalations, prior.escalations + 1);
    assert.equal((await a.history()).replies[0].kind, 'crisis');
    const evidence = randomUUID(),
      reviewer = randomUUID();
    const statement = (protocol = version.protocol, decision = 'handoff_confirmed') =>
      sql`select safety_ops.record_disposition(${id},${protocol},${reviewer},${decision},${evidence}) as done`;
    await assert.rejects(a.query(statement()));
    await assert.rejects(worker.execute(statement()));
    await assert.rejects(a.query(sql`update safety_cases set status='reviewed'`));
    await assert.rejects(operator.execute(statement(version.protocol, 'invalid')));
    assert.equal((await operator.execute(statement('outdated'))).rows[0].done, false);
    const close = async () => (await operator.execute(statement())).rows[0].done;
    assert.deepEqual((await Promise.all([close(), close()])).sort(), [false, true]);
    assert.equal(await current(), undefined);
    const log = (await operator.execute(sql`select * from safety_ops.dispositions where case_id=${id}`)).rows;
    assert.equal(log.length, 1);
    assert.equal(log[0].previous_status, expected);
    assert.equal(log[0].evidence_id, evidence);
    assert.ok(!JSON.stringify(log).includes(a.user));
    assert.equal((await queueHealth(worker)).escalations, prior.escalations);
    assert.equal((await a.query(sql`select paused_at is not null as paused from accounts`))[0].paused, true);
  });
