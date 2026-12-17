import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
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

test('旧姓名修复只使用当前授权和版本的有效来源，重复执行不恢复删除的数据', async t => {
  const { a } = await fixture(t, { reviewUser: `local:${randomUUID().slice(0, 10)}` });
  const operator = connect(process.env.TEST_OPERATOR_URL);
  t.after(() => operator.$client.end());
  const migration = await readFile(
    new URL('../../../packages/database/drizzle/0012_repair_local_names.sql', import.meta.url),
    'utf8'
  );
  const repair = () => operator.execute(sql.raw(migration));
  const turn = async (input, thread = a.id) => {
    assert.equal((await a.send(input, randomUUID(), thread)).status, 202);
    return a.run();
  };
  const activate = async enabled => assert.equal((await a.request('/memory', 'PUT', { enabled })).status, 204);
  await turn('我的名字是授权前');
  await activate(true);
  await turn('我的名字是旧授权');
  await activate(false);
  await activate(true);
  const revoked = await a.create();
  await turn('我的名字是已移除', revoked);
  assert.equal((await a.request(`/conversations/${revoked}`, 'DELETE')).status, 204);
  const old = await turn('我叫小青');
  const firstQuestion = await turn('我叫什么');
  // Simulate the pre-fix extractor, including the wrong expiry on the previous fact.
  await a.query(sql`delete from facts where turn_id<>${old.id}`);
  await a.query(sql`update facts set valid_until=now(),state='confirmed' where turn_id=${old.id}`);
  await a.query(sql`insert into facts(user_id,turn_id,source_no,fact_key,value,state,valid_from,consent_version)
    select user_id,${firstQuestion.id},${firstQuestion.source_no},'name','什么','confirmed',valid_until,consent_version from facts where turn_id=${old.id}`);
  await repair();
  const names = async () =>
    (await (await a.request('/memory')).json()).facts.filter(f => f.fact_key === 'name').map(f => [f.value, f.active]);
  assert.deepEqual(await names(), [['小青', true]]);
  const missed = await turn('我的名字是小兰，我喜欢摄影。');
  await a.query(sql`delete from facts where turn_id=${missed.id} and fact_key='name'`);
  await a.query(sql`update turns set used_keys='{preference}' where id=${missed.id}`);
  await repair();
  await repair();
  assert.deepEqual(await names(), [
    ['小兰', true],
    ['小青', false]
  ]);
  assert.deepEqual(await a.query(sql`select used_keys from turns where id=${missed.id}`), [
    { used_keys: ['preference', 'name'] }
  ]);
  assert.equal((await a.query(sql`select id from outbox where reference=${missed.id}`)).length, 1);
  const plan = await (await a.request('/deletions/preview', 'POST', { key: 'name' })).json();
  assert.equal((await a.request('/deletions', 'POST', { key: 'name', revision: plan.revision })).status, 201);
  await repair();
  assert.deepEqual(await names(), []);
});

test('104 · 旧偏好只拆分已有颜色，保留原始来源与有效期，重复迁移不恢复被删记录', async t => {
  const { a } = await fixture(t);
  const operator = connect(process.env.TEST_OPERATOR_URL);
  t.after(() => operator.$client.end());
  const migration = await readFile(
    new URL('../../../packages/database/drizzle/0013_separate_color.sql', import.meta.url),
    'utf8'
  );
  const repair = () => operator.execute(sql.raw(migration));
  await a.request('/memory', 'PUT', { enabled: true });
  for (const input of ['我喜欢蓝色', '我喜欢绿色', '我喜欢摄影']) {
    await a.send(input);
    await a.run();
  }
  await a.query(sql`update facts set fact_key='preference',state='confirmed' where fact_key='color'`);
  await a.query(sql`update turns set used_keys='{preference}'`);
  const rows = () =>
    a.query(sql`select fact_key,value,turn_id,source_no,valid_from,valid_until from facts order by source_no`);
  const old = await rows();
  await repair();
  await repair();
  assert.deepEqual(
    await rows(),
    old.map(f => ({ ...f, fact_key: f.value === '摄影' ? 'preference' : 'color' }))
  );
  const { revision } = await (await a.request('/deletions/preview', 'POST', { key: 'color' })).json();
  assert.equal((await a.request('/deletions', 'POST', { key: 'color', revision })).status, 201);
  await repair();
  assert.deepEqual(
    (await rows()).map(f => f.value),
    ['摄影']
  );
  assert.deepEqual(
    (await a.history()).replies.map(r => r.input),
    ['我喜欢摄影']
  );
});
