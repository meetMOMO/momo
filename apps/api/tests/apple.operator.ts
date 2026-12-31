import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { signupNoticeVersion, type AppTokens } from '@meetmomo/momo-contract';
import { apiBase, operations } from '@meetmomo/momo-contract/api';
import { asUser, buildExport, connect, sql } from '@meetmomo/momo-database';
import { Hono } from 'hono';
import type { z } from 'zod';
import { appleAccounts } from '../dist/chat/apple.js';
import { createEngine } from '../dist/chat/engine.js';
import { chatRoutes } from '../dist/chat/routes.js';
import { phoneRoutes } from '../dist/chat/v1.js';
import { fakeApple, nonceOf } from './apple-fixture.ts';

// MOMO-US-615 from the outside, as the phone app calls it, on a real database. Apple is a fake one.
const operator = connect(process.env.TEST_OPERATOR_URL, 2);
const rows = async (statement: any): Promise<any[]> => (await operator.execute(statement)).rows;
const setSwitch = (name: string, on: boolean) => rows(sql`select admin.set_switch(${name},${on})`);
const newName = () => `u${randomUUID().slice(0, 12)}`;
const newPerson = () => `001234.${randomUUID().replaceAll('-', '')}.0815`;

test.before(() => setSwitch('registration', true));
test.after(async () => {
  await setSwitch('registration', false);
  await operator.$client.end();
});

type Signup = boolean | 'anyone';
function site(t: TestContext, { signup = 'anyone', apple = true }: { signup?: Signup; apple?: boolean } = {}) {
  const db = connect(process.env.DATABASE_URL, 6);
  t.after(() => db.$client.end());
  const engine = createEngine(db, { generate: async () => '好' } as any, () => true);
  engine.hosted = true;
  const fake = fakeApple();
  const server = {
    idleMs: 3_600_000,
    maxMs: 3_600_000,
    signup,
    ...(apple ? { apple: appleAccounts(fake.settings, { fetch: fake.fetch }) } : {})
  };
  const chat = chatRoutes(engine, { local: true, key: randomUUID(), server }, () => {});
  const phone = new Hono().route(
    apiBase,
    phoneRoutes(chat, async () => undefined)
  );
  let person = 0;
  async function call(
    id: string,
    body?: unknown,
    { access, source = `203.0.113.${(person = (person % 250) + 1)}` }: { access?: string; source?: string } = {}
  ) {
    const { method, path, answers } = operations.find(entry => entry.id === id)!;
    const response = await phone.request(apiBase + path, {
      method: method.toUpperCase(),
      headers: {
        'X-Momo-App': 'ios/9.9.9',
        'X-Forwarded-For': source,
        'Content-Type': 'application/json',
        ...(access ? { Authorization: `Bearer ${access}` } : {})
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    assert.equal(response.headers.get('set-cookie'), null);
    const text = await response.text();
    const answer = text ? JSON.parse(text) : undefined;
    const shape = answers?.[response.status as 200];
    // What the document promises is what comes.
    if (shape) (shape as z.ZodType).parse(answer);
    return { status: response.status, body: answer };
  }
  const agreed = { notice: signupNoticeVersion, agreed: true, timezone: 'Asia/Shanghai', clientName: '我的手机' };
  const vouch = (subject: string) => fake.statement(subject, nonceOf());
  return {
    db,
    fake,
    call,
    agreed,
    vouch,
    // Somebody new who comes with Apple.
    async join(subject = newPerson()) {
      const { status, body } = await call('apple_register', { ...(await vouch(subject)), ...agreed });
      assert.equal(status, 201);
      const { user, access, refresh } = body as AppTokens;
      return { subject, user, access, refresh };
    }
  };
}
const identities = (subject: string) => rows(sql`select user_id from apple_identities where subject=${subject}`);
const refused = (answer: { status: number; body: any }, status: number, error: string) =>
  assert.deepEqual([answer.status, answer.body], [status, { error, retry: error === 'too_many' }]);

test('615.1 · 手机上用账号名和口令注册，注册完就登录了；名字有人用、没同意说明时建不出来', async t => {
  const { call, agreed } = site(t);
  const state = await call('signup_state');
  assert.deepEqual(state.body, { open: true, notice: signupNoticeVersion, anyone: true, apple: true });
  const form = { user: newName(), password: 'sample-password', ...agreed };
  const { status, body } = await call('register', form);
  assert.equal(status, 201);
  assert.equal(body.user, `local:${form.user}`);
  const page = await call('conversations', undefined, { access: body.access });
  assert.deepEqual([page.status, page.body.signIn, page.body.agreed], [200, ['password'], true]);
  const [login] = (await call('logins', undefined, { access: body.access })).body;
  assert.deepEqual([login.client, login.name], ['ios', '我的手机']);
  const [row] = await rows(sql`select origin,notice_version from registrations where user_id=${body.user}`);
  assert.deepEqual(row, { origin: 'open', notice_version: signupNoticeVersion });
  refused(await call('register', form), 409, 'name_taken');
  refused(await call('register', { ...form, user: newName(), notice: '2020-01-01' }), 403, 'notice_changed');
  for (const change of [{ agreed: false }, { password: 'short' }, { user: 'Has Space' }, { user: undefined }])
    refused(await call('register', { ...form, user: newName(), ...change }), 400, 'invalid_request');
  assert.equal((await call('login', { user: form.user, password: form.password })).status, 200);
});

test('615.3 · 第一次用 Apple：先说要注册，同意以后才建账号，之后直接登录，不留下姓名、邮箱和凭证', async t => {
  const { call, agreed, vouch } = site(t);
  const subject = newPerson();
  const statement = await vouch(subject);
  refused(await call('apple_login', statement), 403, 'signup_needed');
  assert.deepEqual(await identities(subject), []);
  // The same statement still works for the signup that follows.
  const joined = await call('apple_register', { ...statement, ...agreed });
  assert.equal(joined.status, 201);
  assert.match(joined.body.user, /^local:apple-[a-z0-9]{10}$/);
  assert.deepEqual(await identities(subject), [{ user_id: joined.body.user }]);
  const { access } = joined.body;
  const page = (await call('conversations', undefined, { access })).body;
  assert.deepEqual([page.signIn, page.agreed], [['apple'], true]);
  assert.deepEqual(await rows(sql`select 1 from local_credentials where user_id=${joined.body.user}`), []);
  // Used up by now, for a login too.
  refused(await call('apple_login', statement), 403, 'apple_refused');
  const again = await call('apple_login', { ...(await vouch(subject)), clientName: '另一台' });
  assert.deepEqual([again.status, again.body.user], [200, joined.body.user]);
  assert.equal((await call('logins', undefined, { access })).body.length, 2);
  for (const table of ['accounts', 'registrations', 'apple_identities', 'login_sessions'])
    assert.ok(
      !JSON.stringify(
        await rows(sql`select * from ${sql.identifier(table)} where user_id=${joined.body.user}`)
      ).includes(statement.token),
      table
    );
});

test('615.3 · 已经有账号的人再点注册就是登录；同时点两次也只有一个账号', async t => {
  const { call, agreed, vouch, join } = site(t);
  const { subject, user } = await join();
  const repeated = await call('apple_register', { ...(await vouch(subject)), ...agreed });
  assert.deepEqual([repeated.status, repeated.body.user], [201, user]);
  const person = newPerson();
  const both = await Promise.all(
    [1, 2, 3].map(async () => call('apple_register', { ...(await vouch(person)), ...agreed }))
  );
  assert.deepEqual(
    both.map(({ status }) => status),
    [201, 201, 201]
  );
  assert.equal(new Set(both.map(({ body }) => body.user)).size, 1);
  assert.equal((await identities(person)).length, 1);
});

test('615.4 · 注册关着时，用 Apple 登录过的人照样能进，新的人不行；没配 Apple 就没有这两个地址', async t => {
  const { call, agreed, vouch, join } = site(t);
  const { subject, user } = await join();
  await setSwitch('registration', false);
  t.after(() => setSwitch('registration', true));
  assert.deepEqual((await call('signup_state')).body, {
    open: false,
    notice: signupNoticeVersion,
    anyone: true,
    apple: true
  });
  assert.equal((await call('apple_login', await vouch(subject))).body.user, user);
  const stranger = newPerson();
  const statement = await vouch(stranger);
  refused(await call('apple_register', { ...statement, ...agreed }), 403, 'registration_closed');
  assert.deepEqual(await identities(stranger), []);
  // A refusal does not use the statement up: signup may open again a moment later.
  await setSwitch('registration', true);
  assert.equal((await call('apple_register', { ...statement, ...agreed })).status, 201);

  const without = site(t, { apple: false });
  assert.equal((await without.call('signup_state')).body.apple, undefined);
  refused(await without.call('apple_login', await without.vouch(subject)), 404, 'not_found');
  refused(await without.call('apple_register', { ...(await without.vouch(subject)), ...agreed }), 404, 'not_found');
});

test('615.5 · 要邀请码的服务器对 Apple 一样严：码、成年、紧急联系人、说明都要，差一样什么都不留', async t => {
  const { call, agreed, vouch } = site(t, { signup: true });
  assert.equal((await call('signup_state')).body.anyone, undefined);
  const [{ id, code }] = await rows(sql`select id,code from admin.issue_invitation(null,'服务器命令',1,1)`);
  const subject = newPerson();
  const form = {
    ...agreed,
    invitation: code,
    birthDate: '1990-05-06',
    contact: { name: '小林', phone: '+86 138 0000 0000' }
  };
  const attempt = async (change: object) => call('apple_register', { ...(await vouch(subject)), ...form, ...change });
  const year = new Date().getUTCFullYear();
  refused(await attempt({ birthDate: `${year - 10}-01-01` }), 403, 'adults_only');
  refused(await attempt({ invitation: 'AAAA-BBBB-CCCC' }), 403, 'invitation_refused');
  refused(await attempt({ notice: '2020-01-01' }), 403, 'notice_changed');
  refused(await attempt({ contact: undefined }), 400, 'invalid_request');
  refused(await attempt({ invitation: undefined }), 400, 'invalid_request');
  assert.deepEqual(await identities(subject), []);
  assert.equal((await rows(sql`select used from admin.invitations where id=${id}`))[0].used, 0);
  const joined = await attempt({});
  assert.equal(joined.status, 201);
  const [row] = await rows(
    sql`select origin,invitation_id,birth_year,contact_name from registrations where user_id=${joined.body.user}`
  );
  assert.deepEqual(row, { origin: 'invited', invitation_id: id, birth_year: 1990, contact_name: '小林' });
  // Two phones at once with the same code: the first one uses it up, and the second one is let in all the same.
  const [once] = await rows(sql`select id,code from admin.issue_invitation(null,'服务器命令',1,1)`);
  const person = newPerson();
  const both = await Promise.all(
    [1, 2].map(async () => call('apple_register', { ...(await vouch(person)), ...form, invitation: once.code }))
  );
  assert.deepEqual(
    both.map(({ status }) => status),
    [201, 201]
  );
  assert.equal(both[0]!.body.user, both[1]!.body.user);
  assert.equal((await rows(sql`select used from admin.invitations where id=${once.id}`))[0].used, 1);
  // With a name and a password it asks for the same.
  const [other] = await rows(sql`select code from admin.issue_invitation(null,'服务器命令',1,1)`);
  const named = { ...form, invitation: other.code, user: newName(), password: 'sample-password' };
  refused(await call('register', { ...named, contact: undefined }), 400, 'invalid_request');
  assert.equal((await call('register', named)).status, 201);
});

test('615.6 · 没有口令的账号改不了口令，也领不到恢复码，说得清楚，不会把人登出去', async t => {
  const { call, join } = site(t);
  const { user, access } = await join();
  refused(
    await call('change_password', { current: 'whatever-it-is', next: 'another-password' }, { access }),
    409,
    'changed'
  );
  refused(await call('recovery_code', {}, { access }), 409, 'changed');
  assert.equal((await call('conversations', undefined, { access })).status, 200);
  // Nobody can guess a password for it either, or bring one in with a recovery code.
  const name = user.slice('local:'.length);
  refused(await call('login', { user: name, password: 'sample-password' }), 403, 'wrong_password');
  assert.notEqual(
    (await call('recover', { user: name, code: 'AAAA-BBBB-CCCC-DDDD-EEEE', next: 'another-password' })).status,
    204
  );
  assert.deepEqual(await rows(sql`select 1 from local_credentials where user_id=${user}`), []);
});

test('615.7 · 全部删除后 Apple 的对应关系也没了，授权跟着取消；同一个人再来是新账号', async t => {
  const { call, agreed, vouch, join, fake } = site(t);
  const erase = async (access: string, appleCode?: string) => {
    const { revision } = (await call('preview_deletion', { key: 'all' }, { access })).body;
    return call('delete', { key: 'all', revision, ...(appleCode ? { appleCode } : {}) }, { access });
  };
  const subject = newPerson();
  const statement = await vouch(subject);
  const { user, access } = (await call('apple_register', { ...statement, ...agreed })).body;
  const ticket = (await call('export', undefined, { access })).body.id;
  const worker = connect(process.env.TEST_WORKER_URL, 1);
  t.after(() => worker.$client.end());
  await asUser(worker, user, tx => buildExport(tx, ticket, new Date()));
  const [file] = await rows(sql`select body from exports where id=${ticket}`);
  assert.deepEqual(Object.keys(file.body.apple), ['linked_at']);
  assert.ok(!JSON.stringify(file.body).includes(subject));
  const gone = await erase(access, fake.code(subject));
  assert.deepEqual([gone.status, gone.body.apple], [201, 'ended']);
  assert.deepEqual(fake.asked.slice(-2), ['/auth/token', '/auth/revoke']);
  assert.deepEqual(await identities(subject), []);
  assert.ok(!JSON.stringify(await rows(sql`select record from recovery.journal`)).includes(subject));
  refused(await call('conversations', undefined, { access }), 401, 'signed_out');
  refused(
    await call('change_password', { current: 'whatever-it-is', next: 'another-password' }, { access }),
    401,
    'signed_out'
  );
  refused(await call('recovery_code', {}, { access }), 401, 'signed_out');
  // What opened the login before opens no account now.
  refused(await call('apple_register', { ...statement, ...agreed }), 403, 'apple_refused');
  assert.deepEqual(await identities(subject), []);
  refused(await call('apple_login', await vouch(subject)), 403, 'signup_needed');
  const back = await call('apple_register', { ...(await vouch(subject)), ...agreed });
  assert.equal(back.status, 201);
  assert.notEqual(back.body.user, user);

  // Without a code, with somebody else's, or with Apple refusing, everything here is gone all the same.
  for (const code of [undefined, fake.code(newPerson()), 'made-up']) {
    const next = await join();
    const answer = await erase(next.access, code);
    assert.deepEqual([answer.status, answer.body.apple], [201, 'by_hand'], code);
    assert.deepEqual(await identities(next.subject), []);
  }
  const named = await call('register', { user: newName(), password: 'sample-password', ...agreed });
  assert.equal('apple' in (await erase(named.body.access)).body, false);
});

test('615.7 · 退回到不认识 Apple 登录的旧版本时删了账号，对应关系也不留下，升级后还能再注册', async t => {
  const { db, call, agreed, vouch, join } = site(t);
  const { subject, user } = await join();
  // What the version before this one does about the account itself.
  await asUser(db, user, async tx => {
    await tx.execute(sql`delete from login_sessions where user_id=${user}`);
    await tx.execute(sql`delete from registrations where user_id=${user}`);
    await tx.execute(sql`update accounts set deleted_at=clock_timestamp() where user_id=${user}`);
  });
  assert.deepEqual(await identities(subject), []);
  assert.equal((await call('apple_register', { ...(await vouch(subject)), ...agreed })).status, 201);
});

test('615.8 · 锁定的账号用 Apple 也进不来；别的用户和后台角色查不到谁用哪个 Apple', async t => {
  const { db, call, vouch, join } = site(t);
  const { subject, user } = await join();
  const other = await join();
  const seen = await asUser(
    db,
    other.user,
    async tx => (await tx.execute(sql`select user_id from apple_identities`)).rows
  );
  assert.deepEqual(seen, [{ user_id: other.user }]);
  assert.deepEqual((await db.execute(sql`select 1 from apple_identities`)).rows, []);
  const worker = connect(process.env.TEST_WORKER_URL, 1);
  t.after(() => worker.$client.end());
  const denied = (work: Promise<unknown>) =>
    assert.rejects(work, (error: any) => /42501/.test(`${error.code} ${error.cause?.code}`));
  await denied(worker.execute(sql`select apple_account(${subject})`));
  await denied(asUser(worker, user, tx => tx.execute(sql`select subject from apple_identities`)));
  await rows(sql`update accounts set disabled_at=clock_timestamp() where user_id=${user}`);
  refused(await call('apple_login', await vouch(subject)), 403, 'apple_refused');
});

test('615.8 · 一个来源拿不对的凭证试 10 次就要等，别的来源不受影响，对的不算次数', async t => {
  const { call, vouch, join } = site(t);
  const { subject } = await join();
  const source = '198.51.100.7';
  const wrong = { token: 'made.up.token', nonce: nonceOf() };
  for (let i = 0; i < 12; i++) assert.equal((await call('apple_login', await vouch(subject), { source })).status, 200);
  for (let i = 0; i < 10; i++) refused(await call('apple_login', wrong, { source }), 403, 'apple_refused');
  refused(await call('apple_login', wrong, { source }), 429, 'too_many');
  assert.equal((await call('apple_login', await vouch(subject))).status, 200);
});

test('609.3 · 没有口令的账号也能让手表登录；账号锁定以后要不到码，要到的也用不了', async t => {
  const { call, join } = site(t);
  const { user, ...mine } = await join();
  const give = async () => {
    const { body } = await call('handoff', { refresh: mine.refresh });
    Object.assign(mine, body.tokens);
    return body.code as string;
  };
  const watch = await call('handoff_login', { code: await give(), clientName: 'Apple Watch' });
  assert.deepEqual([watch.status, watch.body.user], [200, user]);
  const held = await give();
  await rows(sql`update accounts set disabled_at=clock_timestamp() where user_id=${user}`);
  refused(await call('handoff', { refresh: mine.refresh }), 401, 'signed_out');
  refused(await call('handoff_login', { code: held }), 403, 'handoff_refused');
});
