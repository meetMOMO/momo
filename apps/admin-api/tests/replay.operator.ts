import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { connect, sql } from '@meetmomo/momo-database';
import { chooseRegister, readRegister, replayRegister } from '../../../packages/database/dist/replay.js';
import { on, operator, rows, site } from './harness.ts';

// MOMO-US-402 AC7: which register counts when a backup comes back, and what it does to it. `momo.sh restore` runs the
// same program, see scripts/server-drill-light.mjs.
test('402.7 · 登记缺失、断档、比外面旧、两份分叉都不恢复；对得上时删掉的不回来，去过外部的仍写明', async t => {
  const before = site(t);
  const [gone, control] = [await before.user(), await before.user()];
  await before.close();
  const base = (await rows(sql`select seq::int,digest from recovery.head`))[0];
  const copy = `momo_restore_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const [{ name: source }] = await rows(sql`select current_database() as name`);
  const server = connect(on(process.env.TEST_OPERATOR_URL, 'postgres'), 1);
  t.after(async () => {
    await server.execute(sql`drop database if exists ${sql.identifier(copy)} with (force)`);
    await server.$client.end();
  });
  await server.execute(sql`set statement_timeout=0`);
  await operator.$client.end();
  await server.execute(sql`create database ${sql.identifier(copy)} template ${sql.identifier(source)}`);
  await server.execute(sql`revoke connect on database ${sql.identifier(copy)} from public`);

  // After the backup: a message to an outside service, then everything is deleted.
  const live = connect(process.env.TEST_OPERATOR_URL, 2);
  t.after(() => live.$client.end());
  await live.execute(sql`insert into call_attempts(id,user_id,operation,purpose,version,reserved_at,timezone,day,estimate,amount,outcome)
    values (${randomUUID()},${gone.id},'x','generation','aliyun/qwen',now(),'UTC','2026-12-24',1,1,'success')`);
  const after = site(t);
  const leaving = after.page();
  await leaving('/login', { body: { user: gone.name, password: gone.password } });
  const { revision } = (await leaving('/deletions/preview', { body: { key: 'all' } })).body;
  const receipt = (await leaving('/deletions', { body: { key: 'all', revision } })).body;
  const register = await readRegister(live);
  await after.close();
  // The tests before this one leave their accounts in the same database.
  assert.deepEqual(
    register.sent.filter(({ user }) => user === gone.id),
    [{ user: gone.id, service: 'aliyun' }]
  );
  const { head, journal } = register;
  assert.ok(head.seq > base.seq);

  const now = { live: register, copy: null, marker: head, lost: false };
  const older = { ...register, head: { seq: base.seq, digest: base.digest }, journal: journal.slice(0, base.seq) };
  const forked = {
    ...register,
    head: { seq: 1, digest: 'f'.repeat(64) },
    journal: [{ seq: 1, record: '{}', digest: 'f'.repeat(64) }]
  };
  // The digest of the fork is right for its own content.
  const { createHash } = await import('node:crypto');
  forked.head.digest = forked.journal[0].digest = createHash('sha256').update('genesis:1:{}').digest('hex');
  for (const [registers, said] of [
    [{ ...now, live: null }, /读不出完整的删除登记/],
    [{ ...now, live: { ...register, journal: journal.slice(1) } }, /读不出完整的删除登记/],
    [{ ...now, live: { ...register, journal: journal.slice(0, -1) } }, /读不出完整的删除登记/],
    [{ ...now, live: older }, /比现在的数据库新，或者对不上/],
    [{ ...now, marker: 'broken' }, /核对记录读不懂/],
    [{ live: null, copy: null, marker: null, lost: true }, /服务器外没有完整的删除登记/],
    [{ live: null, copy: register, marker: null, lost: true }, /服务器外没有完整的删除登记/],
    [{ live: null, copy: older, marker: head, lost: true }, /可能少了后面的/],
    [{ live: forked, copy: register, marker: head, lost: true }, /两份登记对不上/]
  ] as const)
    assert.throws(() => chooseRegister(registers), said);
  // A new server knows nothing yet, and one that still answers may know more than the copy.
  const empty = { head: { seq: 0, digest: 'genesis' }, journal: [], sent: [] };
  assert.deepEqual(chooseRegister({ live: empty, copy: register, marker: head, lost: true }), register);
  assert.deepEqual(chooseRegister({ live: register, copy: older, marker: older.head, lost: true }), register);

  const restored = connect(on(process.env.TEST_OPERATOR_URL, copy), 1);
  t.after(() => restored.$client.end());
  const found = async (statement: any) => (await restored.execute<any>(statement)).rows;
  const unchanged = async () =>
    assert.deepEqual(await found(sql`select seq::int,digest from recovery.head`), [{ ...base }]);
  // A backup of another database: its own register is no part of this one.
  await assert.rejects(replayRegister(restored, { seq: 1, digest: 'e'.repeat(64) }, now), /不是同一个数据库的/);
  assert.deepEqual(await found(sql`select deleted_at from accounts where user_id=${gone.id}`), [{ deleted_at: null }]);
  await found(sql`update recovery.head set seq=${base.seq},digest=${base.digest}`);
  // Migrating the backup registered something of its own on top.
  await found(sql`update accounts set speech_version=speech_version+1 where user_id=${control.id}`);
  assert.equal(await replayRegister(restored, base, now), head.seq);
  await assert.rejects(unchanged());
  assert.deepEqual(await found(sql`select seq::int,digest from recovery.head`), [head]);
  assert.equal(
    (await found(sql`select deleted_at from accounts where user_id=${gone.id}`))[0].deleted_at === null,
    false
  );
  assert.deepEqual(await found(sql`select 1 from login_sessions`), []);

  await server.execute(sql`grant connect on database ${sql.identifier(copy)} to momo_api,momo_worker,momo_console`);
  const back = site(t, { database: copy });
  const progress = await back.page()(`/deletions/${receipt.id}/status`, {
    body: { user: gone.id, proof: receipt.proof }
  });
  assert.deepEqual(progress.body.retained, ['aliyun']);
  // Not a call of today, so nobody's budget changes.
  assert.deepEqual(await found(sql`select day,amount from call_attempts where operation='restored'`), [
    { day: '1970-01-01', amount: 0 }
  ]);
  await back.close();
  // Never on the database in use.
  await assert.rejects(replayRegister(live, base, now), /isolated/);
});
