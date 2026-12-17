import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { connect, sql, queueHealth } from '@meetmomo/momo-database';
import { version } from '../dist/chat/policy.js';
import { fixture } from './fixture.mjs';

for (const mode of ['failure', 'timeout', 'acknowledged'])
  test(`002.3 · operator-only synthetic disposition after ${mode}`, async t => {
    const { a, engine, provider } = await fixture(t);
    const operator = connect(process.env.TEST_OPERATOR_URL);
    const worker = connect(process.env.TEST_WORKER_URL);
    t.after(() => Promise.all([worker.$client.end(), operator.$client.end()]));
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
    assert.equal((await queueHealth(worker)).escalations, prior.escalations + Number(!ack));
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
