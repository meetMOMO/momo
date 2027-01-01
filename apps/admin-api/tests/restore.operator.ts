import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  asUser,
  checkRegister,
  connect,
  erase,
  preview,
  restoreChanges,
  sql,
  type Entry
} from '@meetmomo/momo-database';
import { answered, browser, on, operator, rows, say, setSwitch, site, type Browser } from './harness.ts';

const paint = async (page: Browser, favoriteColor: string) => {
  const { name, description, style, voice, version } = (await page('/conversations')).body.agent;
  const edited = { name, description, style, voice, version, favoriteColor };
  assert.equal((await page('/agent', { method: 'PUT', body: edited })).status, 200);
};

// The backup is from the time of debugging: the switches are on, the old password and code are in it, and nobody has
// been shut out yet. Everything that was tightened afterwards has to hold (MOMO-US-404, 501, 502, 505, 508, 509).
test('103.2、404.7、501.8、502.7、505.4、508.4、509.4、510.4 · 恢复旧备份后，收紧的东西不会放回来', async t => {
  const before = site(t);
  const admin = await before.signIn('admin');
  await setSwitch('debug', true);
  await setSwitch('registration', true);
  const someone = await before.user({ contact: true });
  const other = await before.user();
  const shut = await before.user();
  const oldCode = (await someone.page('/recovery-code', { body: {} })).body.code;
  const kept = (await other.page('/recovery-code', { body: {} })).body.code;
  const complaint = (
    await someone.page('/complaints', { body: { kind: 'complaint', category: 'content', text: '投诉的内容' } })
  ).body;
  await admin(`/complaints/complaint/${complaint.id}/answer`, { body: { answer: '答复的内容' } });
  const temporary = (await admin(`/accounts/${other.name}/password`, { body: { reason: '本人忘了口令' } })).body
    .password;
  const gone = await before.user({ contact: true });
  await gone.page('/complaints', { body: { kind: 'complaint', category: 'content', text: '要删掉的投诉' } });
  // One of the two who came with Apple leaves after the backup (MOMO-US-615).
  const [left, stayed] = [await before.joined(), await before.joined()];
  // Stopped in the backup and brought back since, and the other way round (MOMO-US-013 AC6).
  const cleared = await before.user();
  await say(cleared.page, '我今年15岁');
  assert.equal((await answered(cleared.id)).kind, 'minor');
  const young = await before.user();
  // The same for an operator's stop (MOMO-US-510).
  const [freed, halted] = [await before.user(), await before.user()];
  await rows(sql`update accounts set suspended_at=now() where user_id=${freed.id}`);
  // One of them names somebody else after the backup.
  const [moved, same] = [await before.user({ contact: true }), await before.user({ contact: true })];
  // Three picked a colour. One picks another later, one deletes everything, and one leaves it at that (MOMO-US-103).
  const [painted, plain] = [await before.user(), await before.user()];
  for (const { page } of [painted, plain, gone]) await paint(page, '橙色');
  await before.close();

  const copy = `momo_restore_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const second = `${copy}_2`;
  const [{ name: source }] = await rows(sql`select current_database() as name`);
  const server = connect(on(process.env.TEST_OPERATOR_URL, 'postgres'), 1);
  t.after(async () => {
    for (const name of [copy, second])
      await server.execute(sql`drop database if exists ${sql.identifier(name)} with (force)`);
    await server.$client.end();
  });
  // Copying takes longer than the two seconds a statement usually gets.
  await server.execute(sql`set statement_timeout=0`);
  // The operator's own connection counts as well.
  await operator.$client.end();
  await server.execute(sql`create database ${sql.identifier(copy)} template ${sql.identifier(source)}`);
  await server.execute(sql`create database ${sql.identifier(second)} template ${sql.identifier(source)}`);

  // What happened after the backup.
  const live = connect(process.env.TEST_OPERATOR_URL, 2);
  t.after(() => live.$client.end());
  const after = site(t);
  const elsewhere = after.page();
  const recovered = await elsewhere('/recover', {
    body: { user: someone.name, code: oldCode, next: 'recovered-password' }
  });
  assert.equal(recovered.status, 200, recovered.text);
  await live.execute(sql`update accounts set disabled_at=now() where user_id=${shut.id}`);
  await live.execute(sql`update accounts set minor_at=null where user_id=${cleared.id}`);
  await live.execute(sql`update accounts set suspended_at=null where user_id=${freed.id}`);
  await live.execute(sql`update accounts set suspended_at=now() where user_id=${halted.id}`);
  const chatting = after.page();
  await chatting('/login', { body: { user: young.name, password: young.password } });
  assert.equal((await say(chatting, '我还未成年')).sent.status, 202);
  const leaving = after.page();
  await leaving('/login', { body: { user: gone.name, password: gone.password } });
  await paint(leaving, '孔雀绿');
  const { revision } = (await leaving('/deletions/preview', { body: { key: 'all' } })).body;
  assert.equal((await leaving('/deletions', { body: { key: 'all', revision } })).status, 201);
  await asUser(after.db, left.id, async tx => {
    const [account] = (await tx.execute<any>(sql`select * from accounts where user_id=${left.id}`)).rows;
    const plan = await preview(tx, account, 'all');
    assert.ok(plan && (await erase(tx, account, 'all', plan.revision)));
  });
  const moving = after.page();
  await moving('/login', { body: { user: moved.name, password: moved.password } });
  const named = { contact: { name: '小周', phone: '13900000000' }, agreed: true };
  assert.equal((await moving('/contact', { method: 'PUT', body: named })).status, 204);
  const painting = after.page();
  await painting('/login', { body: { user: painted.name, password: painted.password } });
  await paint(painting, '孔雀绿');
  // As it was written down before 0040, with the words.
  await live.execute(sql`with said as (select jsonb_build_object('op','agent-color','data',jsonb_build_object(
      'user_id',${painted.id}::text,'agent_version',3,'profile',jsonb_build_object('favoriteColor','孔雀绿')))::text as entry),
    next as (update recovery.head h set seq=seq+1,digest=encode(sha256(convert_to(digest||':'||(seq+1)||':'||entry,'UTF8')),'hex')
      from said returning h.seq,h.digest,entry)
    insert into recovery.journal(seq,record,digest) select seq,entry,digest from next`);
  await live.execute(sql`select admin.set_switch('debug',false)`);
  const headOf = async (db: typeof live) =>
    (await db.execute<any>(sql`select seq::int,digest from recovery.head`)).rows[0];
  const written = async (db: typeof live) =>
    (await db.execute<Entry>(sql`select seq::int,digest,record from recovery.journal order by seq`)).rows;
  const words = /橙色|孔雀绿|小周|13900000000|小林|13800000000/;
  const said = (entries: Entry[]) => entries.filter(({ record }) => words.test(record)).length;
  // Only the one from before says it. 0040 takes the word out and leaves the digest, so the copy that was noted elsewhere
  // is still the beginning of this one. A new entry says which one no longer fits.
  const [older, olderHead] = [await written(live), await headOf(live)];
  assert.equal(said(older), 1);
  await live.execute(sql`select recovery.clean()`);
  const [journal, head] = [await written(live), await headOf(live)];
  assert.equal(said(journal), 0);
  assert.deepEqual(
    journal.slice(0, -1).map(({ digest }) => digest),
    older.map(({ digest }) => digest)
  );
  assert.equal(head.seq, olderHead.seq + 1);
  const start = { seq: 0, digest: 'genesis' };
  assert.equal(checkRegister(start, head, journal).length, journal.length);
  // Nothing is left to take out, so nothing is written down.
  await live.execute(sql`select recovery.clean()`);
  assert.deepEqual(await headOf(live), head);
  // Any other change is found, whatever it calls itself.
  const at = older.findIndex(({ record }) => words.test(record));
  const erased = journal.findLastIndex(({ record }) => JSON.parse(record).op === 'erase');
  const list = JSON.parse(journal.at(-1)!.record);
  const colour = { op: 'agent-color', data: { user_id: gone.id, agent_version: 0 } };
  for (const [index, record] of [
    [at, older[at].record.replace('孔雀绿', '橙色')],
    [at, journal[at].record.replace(painted.id, plain.id)],
    [at, JSON.stringify({ ...JSON.parse(journal[at].record), cleaned: true })],
    [erased, JSON.stringify(colour)],
    [erased, JSON.stringify({ ...colour, cleaned: true })],
    [journal.length - 1, JSON.stringify({ ...list, data: { ...list.data, [erased + 1]: 'f'.repeat(64) } })]
  ] as const)
    assert.throws(() => checkRegister(start, head, journal.with(index, { ...journal[index], record })), /corrupt/);
  assert.throws(() => checkRegister(start, olderHead, journal.slice(0, -1)), /corrupt/);
  await after.close();

  const restored = connect(on(process.env.TEST_OPERATOR_URL, copy), 1);
  t.after(() => restored.$client.end());
  // The console is one more program that must stay out until everything is in place.
  await assert.rejects(restoreChanges(restored, head, journal), /isolated/);
  await server.execute(sql`revoke connect on database ${sql.identifier(copy)} from public`);
  await server.execute(sql`grant connect on database ${sql.identifier(copy)} to momo_console`);
  await assert.rejects(restoreChanges(restored, head, journal), /isolated/);
  await server.execute(sql`revoke connect on database ${sql.identifier(copy)} from momo_console`);
  await restoreChanges(restored, head, journal);
  await restoreChanges(restored, head, journal);
  await server.execute(sql`grant connect on database ${sql.identifier(copy)} to momo_api,momo_worker,momo_console`);

  const found = async (statement: any) => (await restored.execute<any>(statement)).rows;
  assert.deepEqual(await found(sql`select distinct enabled from admin.switches`), [{ enabled: false }]);
  assert.deepEqual(await found(sql`select 1 from admin.operators where disabled_at is null`), []);
  assert.deepEqual(await found(sql`select 1 from admin.invitations where revoked_at is null`), []);
  assert.deepEqual(
    await found(
      sql`select contact_name,contact_phone from registrations where user_id=${gone.id} and contact_name is not null`
    ),
    []
  );
  assert.deepEqual(
    await found(sql`select user_id,subject from apple_identities where user_id in (${left.id},${stayed.id})`),
    [{ user_id: stayed.id, subject: stayed.subject }]
  );
  assert.deepEqual(await found(sql`select body,answer from complaints where user_id=${gone.id}`), [
    { body: null, answer: null }
  ]);
  assert.deepEqual(
    await found(
      sql`select user_id from accounts where minor_at is not null and user_id in (${cleared.id},${young.id},${gone.id})`
    ),
    [{ user_id: young.id }]
  );
  assert.deepEqual(
    await found(
      sql`select user_id from accounts where suspended_at is not null and user_id in (${freed.id},${halted.id})`
    ),
    [{ user_id: halted.id }]
  );
  // A colour from the backup comes back only if it was still the one. What came after it, only the person knows. The copy
  // of the register from before 0040 ends the same way.
  const fromOlder = connect(on(process.env.TEST_OPERATOR_URL, second), 1);
  t.after(() => fromOlder.$client.end());
  await server.execute(sql`revoke connect on database ${sql.identifier(second)} from public`);
  await restoreChanges(fromOlder, olderHead, older);
  for (const db of [restored, fromOlder]) {
    const { rows: agents } = await db.execute(sql`select user_id,agent_profile->>'favoriteColor' as color,
      agent_profile->>'name' as name from relations where user_id in (${painted.id},${plain.id},${gone.id}) order by color nulls last`);
    assert.deepEqual(agents, [
      { user_id: plain.id, color: '橙色', name: 'Momo' },
      { user_id: painted.id, color: null, name: 'Momo' }
    ]);
    const kept = await written(db);
    assert.equal(said(kept), 0);
    assert.equal(checkRegister(start, await headOf(db), kept).length, journal.length);
  }
  const now = site(t, { database: copy });
  const login = (user: string, password: string) => now.page()('/login', { body: { user, password } });
  // Neither the password nor the code from before works. The newer ones are in no backup.
  assert.equal((await login(someone.name, someone.password)).status, 401);
  assert.equal(
    (await now.page()('/recover', { body: { user: someone.name, code: oldCode, next: 'one-more-password' } })).status,
    401
  );
  assert.equal((await login(other.name, temporary)).status, 401);
  assert.equal((await login(shut.name, shut.password)).status, 401);
  // The backup knows only the contact from before, so its owner is asked to look at it, until they say which one holds.
  const returning = now.page();
  const unmoved = now.page();
  await returning('/login', { body: { user: moved.name, password: moved.password } });
  await unmoved('/login', { body: { user: same.name, password: same.password } });
  const asked = async (page: typeof returning) => (await page('/conversations')).body.contact;
  assert.deepEqual([await asked(returning), await asked(unmoved)], ['check', 'given']);
  const earlier = (await returning('/contact')).body;
  assert.deepEqual([earlier.name, earlier.check], ['小林', true]);
  assert.equal((await returning('/contact', { method: 'PUT', body: named })).status, 204);
  assert.equal(await asked(returning), 'given');
  const latest = (await returning('/contact')).body;
  assert.deepEqual([latest.name, latest.check], ['小周', false]);
  assert.equal((await login(gone.name, gone.password)).status, 401);
  // A code nobody has used is still good, and the way back in for somebody whose temporary password is gone.
  const back = await now.page()('/recover', { body: { user: other.name, code: kept, next: 'one-more-password' } });
  assert.equal(back.status, 200);
  assert.equal((await login(other.name, 'one-more-password')).status, 200);

  // The operator from the backup is out until a command lets them in, and even then sees no chat.
  const again = browser(now.app, '/api', 'console');
  assert.equal((await again('/login', { body: admin.who })).status, 401);
  await found(sql`select admin.set_operator(${admin.who.name},true)`);
  assert.equal((await again('/login', { body: admin.who })).status, 200);
  assert.equal((await again('/chats', { body: { account: other.name, reason: '再试一次' } })).status, 403);
  assert.equal((await again(`/accounts/${other.name}/password`, { body: { reason: '再试一次' } })).status, 403);
  const settled = (await again('/complaints')).body.find((row: any) => row.id === complaint.id);
  assert.equal(settled.answer, '答复的内容');
});
