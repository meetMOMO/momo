import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect, reportSettings, sql } from '@meetmomo/momo-database';
import {
  addOperator,
  answered,
  audit,
  browser,
  newName,
  operator,
  rows,
  say,
  setSwitch,
  site,
  until
} from './harness.ts';

test.after(() => operator.$client.end());
const denied = (work: Promise<unknown>, code: RegExp) =>
  assert.rejects(work, (error: any) => code.test(String(error.cause?.code ?? error.code)));

test('501.1、501.3 · 命令建的账号能登录，聊天账号和后台账号互相登不进，没有注册入口', async t => {
  const { app, db, signIn, user, page } = site(t);
  const admin = await signIn('admin');
  assert.deepEqual((await admin('/me')).body, {
    name: admin.who.name,
    role: 'admin',
    debug: false,
    registration: false,
    anyone: false
  });
  await reportSettings(db, { signup: 'open' });
  assert.equal((await admin('/me')).body.anyone, true);
  await reportSettings(db, { signup: 'invited' });
  assert.equal((await admin('/me')).body.anyone, false);
  const chatter = await user();
  const open = browser(app, '/api', 'console');
  assert.equal((await open('/login', { body: { name: chatter.name, password: chatter.password } })).status, 401);
  assert.equal((await page()('/login', { body: { user: admin.who.name, password: admin.who.password } })).status, 401);
  assert.equal((await open('/register', { body: { name: 'x', password: 'y' } })).status, 401);
  const set = (await open('/login', { body: admin.who })).set!;
  assert.match(set, /^__Secure-momo-console=/);
  // The chat may be on the same address, and must not be sent this (D-40).
  assert.match(set, /Path=\/admin\//);
  assert.match(set, /HttpOnly/);
  assert.match(set, /Secure/);
  assert.match(set, /SameSite=Strict/);
  // Neither the password nor what was derived from it is in any table as it is.
  const [stored] = await rows(sql`select o::text as row from admin.operators o where name=${admin.who.name}`);
  assert.ok(!stored.row.includes(admin.who.password));
  assert.equal((await rows(sql`select 1 from admin.sessions where digest=${set.split(/[=;]/)[1]}`)).length, 0);
});

test('501.2 · 15 分钟内输错 10 次后，正确口令也不行；不存在的名字提示一样；别人不受影响', async t => {
  const { app, signIn } = site(t);
  const other = await addOperator('duty');
  const who = await addOperator('duty');
  const open = browser(app, '/api', 'console');
  const guess = (name: string, password = 'wrong-password') => open('/login', { body: { name, password } });
  const missing = newName('nobody');
  for (let i = 0; i < 10; i++) assert.deepEqual((await guess(who.name)).body, { error: 'wrong' });
  for (let i = 0; i < 10; i++) assert.deepEqual((await guess(missing)).body, { error: 'wrong' });
  const known = await guess(who.name, who.password);
  const unknown = await guess(missing);
  assert.deepEqual([known.status, known.body], [429, { error: 'limited' }]);
  assert.deepEqual([unknown.status, unknown.body], [429, { error: 'limited' }]);
  assert.equal((await guess(other.name, other.password)).status, 200);
  await signIn('admin');
  // What was typed as a name nobody has may be a password. It is not written down.
  assert.equal((await rows(sql`select 1 from admin.audit a where a::text like ${`%${missing}%`}`)).length, 0);
  assert.ok((await audit('login_failed')).some(row => row.operator_name === who.name));
});

test('501.2 · 别人从另一个地址输错，本人照样能登录、能改口令', async t => {
  const { app, signIn } = site(t);
  const duty = await signIn('duty');
  const { name, password } = duty.who;
  const open = browser(app, '/api', 'console');
  const from = (source: string, secret: string) => open('/login', { body: { name, password: secret }, source });
  for (let i = 0; i < 10; i++) assert.equal((await from('203.0.113.66', 'wrong-password')).status, 401);
  assert.equal((await from('203.0.113.66', password)).status, 429);
  // What the request itself says about where it comes from does not count.
  assert.equal((await from('198.51.100.7, 203.0.113.66', password)).status, 429);
  assert.equal((await from('203.0.113.67', password)).status, 200);
  assert.equal((await from('203.0.113.66', password)).status, 429);
  const next = 'another-password';
  assert.equal((await duty('/password', { body: { current: password, next } })).status, 204);
  // Inside a login it is counted for the name, wherever it comes from.
  for (let i = 0; i < 10; i++)
    assert.equal(
      (await duty('/password', { body: { current: 'wrong-password', next: password }, source: `203.0.113.${i}` }))
        .status,
      403
    );
  assert.equal((await duty('/password', { body: { current: next, next: password } })).status, 429);
  assert.equal((await from('203.0.113.67', next)).status, 200);
});

test('501.2 · 一个地址换着名字试也只有 60 次，超过的不再算口令、不再写记录，别的地址不受影响', async t => {
  const { app } = site(t);
  const who = await addOperator('duty');
  const open = browser(app, '/api', 'console');
  const guess = (name: string, password = 'wrong-password', source = '203.0.113.90') =>
    open('/login', { body: { name, password }, source });
  const failed = async () => (await audit('login_failed')).length;
  const before = await failed();
  const names = Array.from({ length: 60 }, () => newName('nobody'));
  for (const name of names) assert.equal((await guess(name)).status, 401);
  assert.equal((await failed()) - before, 60);
  assert.equal((await guess(newName('nobody'))).status, 429);
  assert.equal((await guess(who.name, who.password)).status, 429);
  assert.equal((await failed()) - before, 60);
  // The right password costs nothing, so a whole office may log in from one address.
  for (let i = 0; i < 65; i++) assert.equal((await guess(who.name, who.password, '203.0.113.91')).status, 200);
});

test('501.2、504 · 很多人同时试口令，最多占两个数据库连接，给值班的人的通知照样发得出去', async t => {
  const { app, consoleDb } = site(t);
  let [used, most] = [0, 0];
  consoleDb.$client.on('acquire', () => (most = Math.max(most, ++used)));
  consoleDb.$client.on('release', () => used--);
  const open = browser(app, '/api', 'console');
  const burst = Array.from({ length: 40 }, (_, i) =>
    open('/login', { body: { name: newName('nobody'), password: 'wrong-password' }, source: `203.0.113.${i % 20}` })
  );
  for (const answer of await Promise.all(burst)) assert.equal(answer.status, 401);
  assert.ok(most <= 2, `${most} connections at once`);
  assert.ok(most > 0);
  // One address waits for itself, and is turned away once too many of its tries wait.
  const crowd = Array.from({ length: 30 }, () =>
    open('/login', { body: { name: newName('nobody'), password: 'wrong-password' }, source: '203.0.113.200' })
  );
  const answers = (await Promise.all(crowd)).map(answer => answer.status);
  assert.equal(answers.filter(status => status === 401).length, 11);
  // Not “wait for 15 minutes”: they are turned away because of how many wait.
  assert.equal(answers.filter(status => status === 503).length, 19);
});

test('501.2 · 一个 IPv6 网络里换着地址试，算一个来源，别的地方照样能登录', async t => {
  const { app } = site(t);
  const who = await addOperator('duty');
  const open = browser(app, '/api', 'console');
  const guess = (source: string) =>
    open('/login', { body: { name: newName('nobody'), password: 'wrong-password' }, source });
  const crowd = Array.from({ length: 150 }, (_, i) => guess(`2001:db8:7:${i.toString(16)}::1`));
  // All of them have arrived, and most of them would still wait.
  await new Promise(resolve => setTimeout(resolve, 50));
  const own = await open('/login', { body: { name: who.name, password: who.password }, source: '203.0.113.77' });
  assert.equal(own.status, 200);
  const answers = (await Promise.all(crowd)).map(answer => answer.status);
  assert.equal(answers.filter(status => status === 401).length, 11);
  assert.equal(answers.filter(status => status === 503).length, 139);
  // Together they have the wrong tries of one place, whichever address they come from.
  for (let i = 11; i < 60; i++) assert.equal((await guess(`2001:db8:7:${(i + 500).toString(16)}::1`)).status, 401);
  assert.equal((await guess('2001:db8:7:ffff::1')).status, 429);
  assert.equal((await guess('2001:db8:8::1')).status, 401);
});

test('501.6 · 后台账号的新口令不能是太常见的，以前设过的照样能登录', async t => {
  const { app, signIn } = site(t);
  const duty = await signIn('duty');
  const { name } = duty.who;
  const common = ['123456789012', 'aaaaaaaaaaaa', '123412341234', '123456123456', 'password1234', '1q2w3e4r5t6y'];
  const more = ['admin1234567', 'adminadminadmin', `${name}20270101`, `${name}@123456`, `admin${name}`];
  for (const next of [...common, ...more])
    assert.equal((await duty('/password', { body: { current: duty.who.password, next } })).status, 400, next);
  const old = await addOperator('duty', newName('op'), '123456789012');
  assert.equal((await browser(app, '/api', 'console')('/login', { body: old })).status, 200);
});

test('501.4、506.5 · 值班员直接请求管理员的功能都被拒绝', async t => {
  const { signIn, user } = site(t);
  await setSwitch('debug', true);
  const duty = await signIn('duty');
  const someone = await user();
  const reason = '直接请求';
  for (const path of ['/audit', '/accounts', '/invitations', '/usage', '/feedback', '/deletions', '/settings'])
    assert.equal((await duty(path)).status, 403, path);
  for (const [path, body] of [
    [`/accounts/${someone.name}/disable`, { reason }],
    [`/accounts/${someone.name}/logout`, { reason }],
    [`/accounts/${someone.name}/password`, { reason }],
    ['/invitations', { uses: 1, days: 1 }],
    ['/chats', { account: someone.name, reason }]
  ] as const)
    assert.equal((await duty(path, { body })).status, 403, path);
  assert.equal((await someone.page('/conversations')).status, 200);
  await setSwitch('debug', false);
});

test('501.5 · 后台的数据库角色读不了任何表，没有登录也调不了函数', async t => {
  const { consoleDb: db, user } = site(t);
  await user();
  const tables = ['accounts', 'turns', 'memory_items', 'registrations', 'local_credentials', 'complaints'];
  for (const table of [...tables, 'apple_identities'])
    await denied(db.execute(sql`select 1 from ${sql.identifier(table)} limit 1`), /42501/);
  for (const table of ['audit', 'operators', 'sessions', 'switches', 'invitations', 'views', 'secrets']) {
    await denied(db.execute(sql`select 1 from admin.${sql.identifier(table)} limit 1`), /42501/);
    await denied(db.execute(sql`delete from admin.${sql.identifier(table)}`), /42501/);
  }
  for (const statement of [
    sql`select admin.set_switch('debug',true)`,
    sql`select admin.save_operator('x','admin','','')`,
    sql`select admin.issue_invitation(null,'x',1,1)`,
    sql`select safety_ops.record_disposition(gen_random_uuid(),'x',gen_random_uuid(),'false_positive',gen_random_uuid())`,
    sql`select public.stop_channel(gen_random_uuid(),'text','server','{a}')`
  ])
    await denied(db.execute(statement), /42501/);
  for (const token of ['', 'made-up-token'])
    for (const statement of [
      sql`select admin.accounts(${token},'',0)`,
      sql`select admin.audit_log(${token},null,null,null,null,null)`,
      sql`select admin.open_chat(${token},'x','reason')`,
      sql`select admin.cases(${token})`,
      sql`select admin.health(${token},900,900,900)`
    ])
      await denied(db.execute(statement), /M0401/);
  await denied(db.execute(sql`select admin.waiting_cases('not the key')`), /M0401/);
  // The chat service and the worker get nothing in there either.
  for (const url of [process.env.DATABASE_URL, process.env.TEST_WORKER_URL]) {
    const other = connect(url, 1);
    await denied(other.execute(sql`select admin.me('x')`), /42501/);
    await denied(other.execute(sql`select 1 from admin.audit`), /42501/);
    await other.$client.end();
  }
});

test('501.6 · 改口令有记录、没有口令；记录写不进去时口令没有改成；记录不能改', async t => {
  const { app, signIn } = site(t);
  const duty = await signIn('duty');
  const elsewhere = browser(app, '/api', 'console');
  await elsewhere('/login', { body: duty.who });
  const next = 'another-password';
  assert.equal((await duty('/password', { body: { current: 'not-the-password', next } })).status, 403);
  await rows(sql`alter table admin.audit add constraint broken check (action<>'password') not valid`);
  try {
    assert.equal((await duty('/password', { body: { current: duty.who.password, next } })).status, 503);
  } finally {
    await rows(sql`alter table admin.audit drop constraint broken`);
  }
  assert.equal((await browser(app, '/api', 'console')('/login', { body: duty.who })).status, 200);
  assert.equal((await duty('/password', { body: { current: duty.who.password, next } })).status, 204);
  assert.equal((await browser(app, '/api', 'console')('/login', { body: duty.who })).status, 401);
  assert.equal((await elsewhere('/me')).status, 401);
  assert.equal((await duty('/me')).status, 200);
  assert.ok((await audit('password')).some(row => row.operator_name === duty.who.name));
  const everything = await rows(sql`select string_agg(a::text,' ') as text from admin.audit a`);
  assert.doesNotMatch(everything[0].text, /another-password|operator-password/);
  for (const statement of [
    sql`update admin.audit set reason='x'`,
    sql`delete from admin.audit`,
    sql`truncate admin.audit`
  ])
    await assert.rejects(rows(statement));
});

test('501.7 · 调试开关默认关着，命令的改动进记录，页面改不了', async t => {
  const { signIn } = site(t);
  const admin = await signIn('admin');
  assert.equal((await admin('/me')).body.debug, false);
  await setSwitch('debug', true);
  assert.equal((await admin('/me')).body.debug, true);
  for (const path of ['/switches/debug', '/debug', '/me'])
    assert.equal((await admin(path, { body: { on: false } })).status, 404);
  await setSwitch('debug', false);
  const last = (await audit('switch')).slice(-2);
  assert.deepEqual(
    last.map(({ operator_name, target, detail }) => [operator_name, target, detail.to]),
    [
      ['服务器命令', 'debug', true],
      ['服务器命令', 'debug', false]
    ]
  );
});

test('501.9 · 按时间、操作人和账号查得到记录，包括失败的登录', async t => {
  const { app, signIn, user } = site(t);
  const admin = await signIn('admin');
  const second = await signIn('admin');
  const someone = await user();
  const started = new Date().toISOString();
  await browser(app, '/api', 'console')('/login', { body: { name: second.who.name, password: 'wrong-password' } });
  await second(`/accounts/${someone.name}/logout`, { body: { reason: '用户说丢了手机' } });
  const query = (values: Record<string, string>) => admin(`/audit?${new URLSearchParams(values)}`);
  const byOperator = (await query({ operator: second.who.name })).body;
  assert.deepEqual(
    byOperator.map((row: any) => row.action),
    ['logins_end', 'login_failed', 'login']
  );
  const byAccount = (await query({ account: someone.name })).body;
  assert.deepEqual(
    byAccount.map((row: any) => [row.action, row.reason, row.detail.logins]),
    [['logins_end', '用户说丢了手机', 1]]
  );
  assert.ok((await query({ since: started })).body.every((row: any) => Date.parse(row.at) >= Date.parse(started)));
  assert.deepEqual((await query({ until: '2020-01-01T00:00:00Z' })).body, []);
});

test('502.1 · 按名字的一部分搜索账号；老账号的创建时间是未知；没有聊天内容', async t => {
  const { signIn, user } = site(t);
  const admin = await signIn('admin');
  const old = await user();
  await rows(sql`update accounts set created_at=null where user_id=${old.id}`);
  await say(old.page, '这句话不该出现在后台列表里');
  await answered(old.id);
  const found = (await admin(`/accounts?search=${old.name.slice(3)}`)).body;
  assert.equal(found.total, 1);
  assert.equal(found.accounts[0].account, old.name);
  assert.equal(found.accounts[0].created_at, null);
  assert.ok(found.accounts[0].last_input);
  assert.deepEqual(
    [found.accounts[0].disabled, found.accounts[0].deleted, found.accounts[0].agreed],
    [false, false, true]
  );
  assert.doesNotMatch(JSON.stringify(found), /不该出现/);
});

test('502.2 · 邀请码只显示一次，列表看得到谁发的、剩几次、谁用过', async t => {
  const { signIn, page } = site(t);
  const admin = await signIn('admin');
  await setSwitch('registration', true);
  const { body: invitation, status } = await admin('/invitations', { body: { uses: 2, days: 3 } });
  assert.equal(status, 201);
  const name = newName();
  const { signupNoticeVersion } = await import('@meetmomo/momo-contract');
  const made = await page()('/register', {
    body: {
      invitation: invitation.code,
      user: name,
      password: 'sample-password',
      birthDate: '1990-05-06',
      contact: { name: '小林', phone: '13800000000' },
      notice: signupNoticeVersion,
      agreed: true
    }
  });
  assert.equal(made.status, 201, made.text);
  await setSwitch('registration', false);
  const listed = (await admin('/invitations')).body.find((row: any) => row.id === invitation.id);
  assert.deepEqual(
    [listed.issuer, listed.uses, listed.used, listed.accounts, listed.state],
    [admin.who.name, 2, 1, [name], 'open']
  );
  assert.ok(!JSON.stringify((await admin('/invitations')).body).includes(invitation.code));
  assert.equal((await admin(`/invitations/${invitation.id}/revoke`, { method: 'POST' })).status, 204);
  assert.equal((await admin(`/invitations/${invitation.id}/revoke`, { method: 'POST' })).status, 409);
});

test('502.3 · 停用后立刻出不来进不去，排队的消息不再回复；启用后原样回来', async t => {
  const { signIn, user, page, engine } = site(t);
  const admin = await signIn('admin');
  const someone = await user();
  const other = await user();
  const first = await say(someone.page, '第一句');
  await answered(someone.id);
  // The next one is on its way when the account is closed.
  let release = () => {};
  const held = new Promise<void>(resolve => (release = resolve));
  engine.provider = { ...engine.provider, generate: async () => (await held, '来晚了') } as any;
  const second = await say(someone.page, '第二句', first.conversation);
  assert.equal(second.sent.status, 202);
  assert.equal((await admin(`/accounts/${someone.name}/disable`, { body: {} })).status, 400);
  assert.equal((await admin(`/accounts/${someone.name}/disable`, { body: { reason: '测试停用' } })).status, 204);
  release();
  assert.equal((await someone.page('/conversations')).status, 401);
  const wrong = await page()('/login', { body: { user: someone.name, password: 'wrong-password' } });
  const right = await page()('/login', { body: { user: someone.name, password: someone.password } });
  assert.deepEqual([right.status, right.body], [wrong.status, wrong.body]);
  const [turn] = await rows(sql`select state,reply from turns where client_message_id=${second.client}`);
  assert.deepEqual(turn, { state: 'cancelled', reply: null });
  assert.equal((await other.page('/conversations')).status, 200);
  assert.equal((await admin(`/accounts/${someone.name}/enable`, { body: { reason: '测试启用' } })).status, 204);
  const back = page();
  assert.equal((await back('/login', { body: { user: someone.name, password: someone.password } })).status, 200);
  const history = (await back(`/conversations/${first.conversation}/turns`)).body;
  assert.match(JSON.stringify(history), /第一句/);
});

test('502.4、502.5、508.1 · 临时口令只能用一次，先设新口令；开关关着、没同意或已删除时都不行', async t => {
  const { signIn, user, page } = site(t);
  const admin = await signIn('admin');
  const someone = await user();
  const reset = (name: string) => admin(`/accounts/${name}/password`, { body: { reason: '本人忘了口令' } });
  assert.equal((await reset(someone.name)).status, 403);
  assert.equal((await someone.page('/conversations')).status, 200);
  await setSwitch('debug', true);
  // The list tells an admin whose answer got lost that there is one nobody has used.
  const waits = async () =>
    (await admin(`/accounts?search=${someone.name}`)).body.accounts.find((row: any) => row.account === someone.name)
      .temporary;
  assert.equal(await waits(), false);
  const lost = (await reset(someone.name)).body.password;
  assert.equal(await waits(), true);
  const { body, status } = await reset(someone.name);
  assert.equal(status, 201);
  assert.equal((await page()('/login', { body: { user: someone.name, password: lost } })).status, 401);
  assert.equal((await someone.page('/conversations')).status, 401);
  assert.equal((await page()('/login', { body: { user: someone.name, password: someone.password } })).status, 401);
  const restricted = page();
  const login = await restricted('/login', { body: { user: someone.name, password: body.password } });
  assert.deepEqual([login.status, login.body], [200, { user: someone.id, newPassword: true }]);
  assert.equal(await waits(), false);
  for (const path of ['/conversations', '/memory', '/sessions', '/channels'])
    assert.deepEqual(
      [(await restricted(path)).status, (await restricted(path)).body],
      [403, { error: 'new_password_needed' }]
    );
  assert.equal((await restricted('/conversations', { method: 'POST' })).status, 403);
  assert.equal((await page()('/login', { body: { user: someone.name, password: body.password } })).status, 401);
  assert.equal((await restricted('/password', { body: { next: body.password } })).status, 400);
  assert.equal((await restricted('/password', { body: { next: 'my-new-password' } })).status, 204);
  // The same again when the answer got lost. Another one takes the password there is now (MOMO-US-509).
  assert.equal((await restricted('/password', { body: { next: 'my-new-password' } })).status, 204);
  assert.equal((await restricted('/password', { body: { next: 'another-password' } })).status, 403);
  assert.equal((await restricted('/conversations')).status, 200);
  assert.equal((await page()('/login', { body: { user: someone.name, password: 'my-new-password' } })).status, 200);
  const text = JSON.stringify(await rows(sql`select * from admin.audit where target=${someone.id}`));
  assert.ok(!text.includes(body.password) && /password_reset/.test(text));

  // Switched off before it was used.
  const unused = (await reset(someone.name)).body.password;
  await setSwitch('debug', false);
  assert.equal(await waits(), false);
  assert.equal((await page()('/login', { body: { user: someone.name, password: unused } })).status, 401);
  await setSwitch('debug', true);
  assert.equal((await page()('/login', { body: { user: someone.name, password: unused } })).status, 401);
  assert.equal((await reset((await user({ agreed: false })).name)).status, 409);
  const gone = await user();
  const { revision } = (await gone.page('/deletions/preview', { body: { key: 'all' } })).body;
  assert.equal((await gone.page('/deletions', { body: { key: 'all', revision } })).status, 201);
  assert.equal((await reset(gone.name)).status, 404);
  await setSwitch('debug', false);
});

test('615.6 · 用 Apple 登录的账号在列表里写明，没有口令可以重置，试了也不会把人登出去', async t => {
  const { signIn, joined, user } = site(t);
  const admin = await signIn('admin');
  const someone = await joined();
  const named = await user();
  const seen = async (name: string) => (await admin(`/accounts?search=${name}`)).body.accounts[0].apple;
  assert.deepEqual([await seen(someone.name), await seen(named.name)], [true, false]);
  await setSwitch('debug', true);
  const reset = await admin(`/accounts/${someone.name}/password`, { body: { reason: '本人登不进' } });
  assert.deepEqual([reset.status, reset.body], [409, { error: 'no_password' }]);
  await setSwitch('debug', false);
  assert.deepEqual(await rows(sql`select 1 from local_credentials where user_id=${someone.id}`), []);
  assert.equal((await rows(sql`select 1 from login_sessions where user_id=${someone.id}`)).length, 1);
  assert.deepEqual(
    await rows(sql`select 1 from admin.audit where action='password_reset' and target=${someone.id}`),
    []
  );
  assert.equal((await admin(`/accounts/${someone.name}/logout`, { body: { reason: '用户要求' } })).status, 204);
  assert.deepEqual(await rows(sql`select 1 from login_sessions where user_id=${someone.id}`), []);
});

test('502.6 · 结束一个账号的全部登录，口令不变', async t => {
  const { signIn, user, page } = site(t);
  const admin = await signIn('admin');
  const someone = await user();
  const window = page();
  await window('/login', { body: { user: someone.name, password: someone.password } });
  assert.equal((await admin(`/accounts/${someone.name}/logout`, { body: { reason: '用户要求' } })).status, 204);
  assert.equal((await window('/conversations')).status, 401);
  assert.equal((await someone.page('/conversations')).status, 401);
  assert.equal((await window('/login', { body: { user: someone.name, password: someone.password } })).status, 200);
});

test('509.1–3 · 恢复码只给一次，改过口令照样能用；用它设新口令，旧登录和旧码都失效；输错和不存在一样', async t => {
  const { user, page } = site(t);
  const someone = await user();
  const issued = await someone.page('/recovery-code', { body: {} });
  assert.equal(issued.status, 201);
  assert.match(issued.body.code, /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3}$/);
  assert.equal((await someone.page('/recovery-code', { body: {} })).status, 409);
  const recover = (user: string, code: string, next = 'recovered-password') =>
    page()('/recover', { body: { user, code, next } });
  const wrong = await recover(someone.name, 'AAAA-AAAA-AAAA-AAAA');
  const nobody = await recover(newName('none'), 'AAAA-AAAA-AAAA-AAAA');
  assert.deepEqual([wrong.status, wrong.body], [nobody.status, nobody.body]);
  assert.equal(wrong.status, 401);
  assert.equal((await someone.page('/conversations')).status, 200);
  // A change of the password leaves the code alone, and the page says so.
  const changed = { current: someone.password, next: 'changed-password' };
  assert.equal((await someone.page('/password', { body: changed })).status, 204);
  const typed = issued.body.code.toLowerCase().replaceAll('-', ' ');
  const done = await recover(someone.name, typed);
  assert.equal(done.status, 200);
  assert.notEqual(done.body.code, issued.body.code);
  assert.equal((await someone.page('/conversations')).status, 401);
  assert.equal((await recover(someone.name, issued.body.code)).status, 401);
  for (const password of [someone.password, 'changed-password'])
    assert.equal((await page()('/login', { body: { user: someone.name, password } })).status, 401);
  const back = page();
  assert.equal((await back('/login', { body: { user: someone.name, password: 'recovered-password' } })).status, 200);
  // Another one for whoever knows the password. The one before it stops working.
  assert.equal((await back('/recovery-code', { body: { password: 'not-it' } })).status, 403);
  const again = await back('/recovery-code', { body: { password: 'recovered-password' } });
  assert.equal(again.status, 201);
  assert.equal((await recover(someone.name, done.body.code)).status, 401);
  for (let i = 0; i < 9; i++) await recover(someone.name, 'AAAA-AAAA-AAAA-AAAA');
  assert.equal((await recover(someone.name, again.body.code)).status, 429);
  const [stored] = await rows(sql`select c::text as row from local_credentials c where user_id=${someone.id}`);
  for (const code of [issued.body.code, done.body.code, again.body.code]) assert.ok(!stored.row.includes(code));
});

test('505 · 三种投诉在一个队列里，答复一次，本人看得到，撤回后答不了，导出和删除都带上', async t => {
  const { signIn, user, engine } = site(t);
  const duty = await signIn('duty');
  const someone = await user();
  const other = await user();
  const file = (kind: string, text: string) =>
    someone.page('/complaints', { body: { kind, category: 'content', text } });
  const complaint = (await file('complaint', '投诉的内容')).body;
  const appeal = (await file('appeal', '申诉的内容')).body;
  await rows(sql`update complaints set due_at=now()-interval '1 hour' where id=${appeal.id}`);
  engine.unchecked = false;
  engine.safety = { screen: async () => ({ label: 'other' }), review: async () => ({ approved: true }) } as any;
  const { conversation } = await say(someone.page, '这句会得到安全提示');
  const turn = await answered(someone.id);
  assert.notEqual(turn.kind, 'normal');
  const put = () =>
    someone.page(`/replies/${turn.reply_id}/feedback`, { method: 'PUT', body: { category: 'inappropriate' } });
  assert.equal((await put()).status, 200);
  const queue = async () => (await duty('/complaints')).body.filter((row: any) => row.account === someone.name);
  const waiting = await queue();
  assert.deepEqual(
    waiting.map((row: any) => [row.source, row.kind, row.overdue]),
    [
      ['complaint', 'appeal', true],
      ['complaint', 'complaint', false],
      ['notice', 'appeal', false]
    ]
  );
  const answer = (source: string, id: string, text: string) =>
    duty(`/complaints/${source}/${id}/answer`, { body: { answer: text } });
  assert.equal((await answer('complaint', complaint.id, '   ')).status, 400);
  assert.equal((await answer('complaint', complaint.id, '我们已经改了')).status, 204);
  assert.equal((await answer('complaint', complaint.id, '第二次答复')).status, 409);
  const notice = waiting.find((row: any) => row.source === 'notice');
  assert.equal(Date.parse(notice.due_at) - Date.parse(notice.created_at), 7 * 86400000);
  assert.equal((await answer('notice', notice.id, '提示是对的')).status, 204);
  const mine = (await someone.page('/complaints')).body;
  assert.deepEqual(
    mine.map((row: any) => [row.source, row.state, row.answer]).sort(),
    [
      ['form', 'received', null],
      ['form', 'resolved', '我们已经改了'],
      ['notice', 'resolved', '提示是对的']
    ].sort()
  );
  assert.deepEqual((await other.page('/complaints')).body, []);
  assert.ok(
    (await audit('complaint_answer')).some(row => row.target === complaint.id && row.operator_name === duty.who.name)
  );

  // Withdrawn while somebody was reading it.
  await someone.page(`/replies/${turn.reply_id}/feedback`, { method: 'DELETE' });
  await put();
  const open = (await queue()).find((row: any) => row.source === 'notice' && !row.answered_at);
  await someone.page(`/replies/${turn.reply_id}/feedback`, { method: 'DELETE' });
  assert.equal((await answer('notice', open.id, '来晚了')).status, 410);
  assert.ok(!(await queue()).some((row: any) => row.source === 'notice'));
  await put();
  const again = (await queue()).find((row: any) => row.source === 'notice');
  await someone.page(`/conversations/${conversation}`, { method: 'DELETE' });
  assert.equal((await answer('notice', again.id, '来晚了')).status, 410);

  const { exportFile, asUser, buildExport } = await import('@meetmomo/momo-database');
  const worker = connect(process.env.TEST_WORKER_URL, 1);
  const [a] = await rows(sql`select * from accounts where user_id=${someone.id}`);
  const api = connect(process.env.DATABASE_URL, 1);
  const file1 = await asUser(api, someone.id, tx => exportFile(tx, a, new Date()));
  await asUser(worker, someone.id, tx => buildExport(tx, file1.id, new Date()));
  assert.match(JSON.stringify((await someone.page(`/exports/${file1.id}`)).body.complaints), /我们已经改了/);
  await worker.$client.end();
  await api.$client.end();
  const { revision } = (await someone.page('/deletions/preview', { body: { key: 'all' } })).body;
  assert.equal((await someone.page('/deletions', { body: { key: 'all', revision } })).status, 201);
  assert.deepEqual(await rows(sql`select distinct body,answer from complaints where user_id=${someone.id}`), [
    { body: null, answer: null }
  ]);
});

test('013.6、505 · 自述未成年后申诉：排在前面，要先决定才能答复，只有判断是误会才恢复回复', async t => {
  const { signIn, user } = site(t);
  const duty = await signIn('duty');
  const admin = await signIn('admin');
  const someone = await user();
  const other = await user();
  const appeal = async (person: typeof someone, text: string) =>
    (await person.page('/complaints', { body: { kind: 'appeal', category: 'age', text } })).body;
  const queued = async (id: string) => (await duty('/complaints')).body.find((row: any) => row.id === id);
  const answer = (id: string, body: object) => duty(`/complaints/complaint/${id}/answer`, { body });
  const state = async () => (await someone.page('/conversations')).body.stopped;
  const listed = async () => (await admin(`/accounts?search=${someone.name}`)).body.accounts[0].minor;

  // Nothing to decide for an account that was never stopped.
  const idle = await appeal(other, '没有被停过');
  assert.equal((await queued(idle.id)).stopped, false);
  assert.equal((await answer(idle.id, { answer: '你的账号没有停' })).status, 204);

  const { conversation } = await say(someone.page, '我今年15岁');
  assert.equal((await answered(someone.id)).kind, 'minor');
  assert.equal(await state(), 'minor');
  assert.equal(await listed(), true);
  const first = await appeal(someone, '我开玩笑的');
  assert.equal(first.days, 3);
  assert.equal((await queued(first.id)).stopped, true);
  assert.equal((await answer(first.id, { answer: '看过了' })).status, 400);
  assert.equal((await answer(first.id, { answer: '看过了，先不恢复', resume: false })).status, 204);
  assert.equal((await answer(first.id, { answer: '改主意了', resume: true })).status, 409);
  assert.equal(await state(), 'minor');

  const second = await appeal(someone, '那句说的是我弟弟');
  assert.equal((await answer(second.id, { answer: '是误会，已经恢复', resume: true })).status, 204);
  assert.equal(await state(), undefined);
  assert.equal(await listed(), false);
  const mine = (await someone.page('/complaints')).body;
  assert.equal(mine.find((row: any) => row.id === second.id).answer, '是误会，已经恢复');
  const { client } = await say(someone.page, '今天天气不错', conversation);
  await until(
    async () => (await rows(sql`select 1 from turns where client_message_id=${client} and state='committed'`)).length,
    'reply after the stop'
  );
  assert.equal((await answered(someone.id)).kind, 'normal');
  const decisions = (await audit('complaint_answer')).filter(row => [first.id, second.id].includes(row.target));
  assert.deepEqual(
    decisions.map(row => row.detail.replies),
    ['stopped', 'resumed']
  );
  assert.deepEqual(
    [await queued(first.id), await queued(second.id)].map(({ suspended, minor }) => [suspended, minor]),
    [
      [false, false],
      [false, false]
    ]
  );
  // An appeal that was open before the replies stopped decides nothing about the new stop.
  const stale = await appeal(someone, '停止之前提交的');
  await say(someone.page, '我其实未满18岁', conversation);
  await until(async () => (await state()) === 'minor', 'second stop');
  assert.deepEqual([(await queued(stale.id)).stopped, (await queued(stale.id)).minor], [false, true]);
  assert.equal((await answer(stale.id, { answer: '请重新申诉', resume: true })).status, 204);
  assert.equal(await state(), 'minor');
});

test('510.3、505 · 被工作人员停用的账号申诉：队列写明停用和未成年，答复不会启用，记录里不说恢复了', async t => {
  const { signIn, user } = site(t);
  const [duty, admin] = [await signIn('duty'), await signIn('admin')];
  const someone = await user();
  const appeal = async (category: string, text: string) =>
    (await someone.page('/complaints', { body: { kind: 'appeal', category, text } })).body.id as string;
  const queued = async (id: string) => {
    const { stopped, suspended, minor } = (await duty('/complaints')).body.find((row: any) => row.id === id);
    return { stopped, suspended, minor };
  };
  const answer = (id: string, body: object) => duty(`/complaints/complaint/${id}/answer`, { body });
  const state = async () => (await someone.page('/conversations')).body.stopped;
  const step = (name: string) => admin(`/accounts/${someone.name}/${name}`, { body: { reason: '核对停用' } });

  const early = await appeal('account', '还没有停用');
  assert.deepEqual(await queued(early), { stopped: false, suspended: false, minor: false });
  assert.equal((await step('suspend')).status, 204);
  assert.deepEqual(await queued(early), { stopped: false, suspended: true, minor: false });
  assert.equal((await answer(early, { answer: '管理员还没有启用' })).status, 204);
  assert.equal(await state(), 'suspended');

  // Both at once. The one who answers may take back only what was said about the age.
  await rows(sql`update accounts set minor_at=now() where user_id=${someone.id}`);
  const both = await appeal('age', '我已经满 18 岁');
  assert.deepEqual(await queued(both), { stopped: true, suspended: true, minor: true });
  assert.equal((await answer(both, { answer: '年龄是误会，账号还停用着', resume: true })).status, 204);
  assert.equal(await state(), 'suspended');
  const [account] = await rows(sql`select minor_at,suspended_at from accounts where user_id=${someone.id}`);
  assert.deepEqual([account.minor_at, account.suspended_at === null], [null, false]);
  const noted = (await audit('complaint_answer')).filter(row => [early, both].includes(row.target));
  assert.deepEqual(
    noted.map(row => row.detail.replies),
    [undefined, 'suspended']
  );
  // Somebody on duty cannot start it again. An administrator can.
  const tried = await duty(`/accounts/${someone.name}/unsuspend`, { body: { reason: '核对停用' } });
  assert.equal(tried.status, 403);
  assert.equal((await step('unsuspend')).status, 204);
  assert.equal(await state(), undefined);
});

test('502、505 · 锁定的账号申诉过：队列写明锁定，答复不会解除，记录里不说恢复了', async t => {
  const { signIn, user } = site(t);
  const [duty, admin] = [await signIn('duty'), await signIn('admin')];
  const someone = await user();
  const appeal = async (category: string) =>
    (await someone.page('/complaints', { body: { kind: 'appeal', category, text: '说的是我弟弟' } })).body.id as string;
  const queued = async (id: string) => (await duty('/complaints')).body.find((row: any) => row.id === id);
  const step = (name: string) => admin(`/accounts/${someone.name}/${name}`, { body: { reason: '像是被别人登录了' } });
  const stopped = async () =>
    (
      await rows(sql`select disabled_at is not null as locked,minor_at is not null as minor from accounts
      where user_id=${someone.id}`)
    )[0];

  await rows(sql`update accounts set minor_at=now() where user_id=${someone.id}`);
  const [first, second] = [await appeal('age'), await appeal('other')];
  assert.equal((await queued(first)).locked, false);
  assert.equal((await step('disable')).status, 204);
  for (const id of [first, second]) {
    const { locked, suspended, minor } = await queued(id);
    assert.deepEqual([locked, suspended, minor], [true, false, true]);
  }
  const answer = { answer: '年龄是误会，账号还锁定着', resume: true };
  assert.equal((await duty(`/complaints/complaint/${first}/answer`, { body: answer })).status, 204);
  assert.deepEqual(await stopped(), { locked: true, minor: false });
  // Nothing is said any more once it is answered.
  assert.equal((await queued(first)).locked, false);
  const noted = (await audit('complaint_answer')).filter(row => row.target === first);
  assert.deepEqual(
    noted.map(row => row.detail.replies),
    ['locked']
  );
  assert.equal((await duty(`/accounts/${someone.name}/enable`, { body: { reason: '核对' } })).status, 403);
  assert.equal((await step('enable')).status, 204);
  assert.equal((await queued(second)).locked, false);
});

test('506 · 状态、重跑、停用和恢复', async t => {
  const { signIn, user, page } = site(t);
  const duty = await signIn('duty');
  const admin = await signIn('admin');
  const someone = await user();
  const job = async (operation: string, state: string) =>
    (
      await rows(sql`insert into outbox(user_id,operation,reference,data_version,consent_version,state,attempts)
        values (${someone.id},${operation},gen_random_uuid(),0,0,${state},5) returning id`)
    )[0].id;
  const failed = await job('external', 'failed');
  const backup = await job('backup', 'failed');
  await rows(sql`insert into call_attempts(id,user_id,operation,purpose,version,outcome,timezone,day,estimate,reserved_at)
    values (gen_random_uuid(),${someone.id},'x/generation','generation','aliyun/m/primary','unknown','Asia/Shanghai','2026-12-24',1,now()-interval '5 minutes')`);
  const state = (await duty('/status')).body;
  assert.ok(state.alerts.includes('failed') && state.alerts.includes('unknown'), JSON.stringify(state.alerts));
  assert.ok(!JSON.stringify(state).includes(someone.name));
  assert.deepEqual(
    state.jobs
      .filter((row: any) => [failed, backup].includes(row.id))
      .map((row: any) => [row.operation, row.replay])
      .sort(),
    [
      ['backup', false],
      ['external', true]
    ]
  );
  assert.equal((await duty('/status/unknown', { method: 'POST' })).status, 204);
  assert.ok(!(await duty('/status')).body.alerts.includes('unknown'));
  assert.equal((await duty(`/jobs/${failed}/replay`, { method: 'POST' })).status, 204);
  assert.equal((await duty(`/jobs/${backup}/replay`, { method: 'POST' })).status, 409);
  assert.deepEqual(await rows(sql`select operation,state from outbox where id in (${failed},${backup}) order by 1`), [
    { operation: 'backup', state: 'failed' },
    { operation: 'external', state: 'queued' }
  ]);

  const stop = (channel: string, faults: string[]) =>
    duty(`/channels/${channel}/stop`, { body: { faults, reason: '演练' } });
  assert.equal((await stop('greeting', ['content'])).status, 400);
  assert.equal((await stop('text', [])).status, 400);
  const speech = (await stop('speech', ['content'])).body.id;
  assert.equal((await someone.page('/conversations')).status, 200);
  const text = (await stop('text', ['content', 'privacy'])).body.id;
  assert.equal((await stop('text', ['content'])).status, 409);
  assert.equal((await someone.page('/conversations')).status, 503);
  assert.equal((await page()('/login', { body: { user: someone.name, password: someone.password } })).status, 503);
  const resume = (who: typeof duty, id: string, body: object) =>
    who(`/incidents/${id}/resume`, { body: { reason: '修好了', ...body } });
  const whole = { build: 'v0.8.1', passed: ['content', 'privacy'] };
  assert.equal((await resume(duty, text, whole)).status, 403);
  assert.equal((await resume(admin, text, { passed: whole.passed })).status, 400);
  assert.equal((await resume(admin, text, { ...whole, passed: ['content'] })).status, 400);
  assert.equal((await someone.page('/conversations')).status, 503);
  assert.equal((await resume(admin, text, whole)).status, 204);
  assert.equal((await resume(admin, speech, { build: 'v0.8.1', passed: ['content'] })).status, 204);
  assert.equal((await someone.page('/conversations')).status, 200);
  const stops = await audit('channel_stop');
  assert.deepEqual(
    stops.map(row => [row.operator_name, row.reason, row.detail.channel]),
    [
      [duty.who.name, '演练', 'speech'],
      [duty.who.name, '演练', 'text']
    ]
  );
  assert.equal((await audit('channel_resume')).length, 2);
});

test('506.1 · 取数不用读整张表，到期清理和没有回复的消息都走索引；做完的任务不算，取消了的外部任务照样算', async t => {
  const someone = await site(t).user();
  const external = async () => (await rows(sql`select queue_health() as stats`))[0].stats.external;
  const before = await external();
  for (const state of ['done', 'cancelled'])
    await rows(sql`insert into outbox(user_id,operation,reference,data_version,consent_version,state,attempts)
      values (${someone.id},'external',gen_random_uuid(),0,0,${state},1)`);
  assert.equal(await external(), before + 1);
  await operator.transaction(async tx => {
    // In a small table reading everything is the cheaper way. With that off, it is only done where no index fits. A plan
    // from before is not made again by itself.
    await tx.execute(sql`set local enable_seqscan=off`);
    await tx.execute(sql`discard plans`);
    // How often each was read by this connection: a table as a whole, or an index.
    const scans = async () =>
      (
        await tx.execute<{
          name: string;
          n: number;
        }>(sql`select name,pg_stat_get_xact_numscans(name::regclass)::integer as n
          from unnest(array['turns','outbox','call_attempts','turn_kept','export_expiry','login_expiry','turn_order']) name`)
      ).rows.map(row => row.n);
    const start = await scans();
    await tx.execute(sql`select queue_health(),screening_health(900),intent_health(900),latency_health(900)`);
    assert.deepEqual(await scans(), start);
    await tx.execute(sql`select maintain_retention()`);
    const cleaned = await scans();
    assert.ok(cleaned[3]! > start[3]!);
    // Whether anything expired is left (MOMO-US-412) is one look at the start of each index.
    await tx.execute(sql`select admin.overdue()`);
    const looked = await scans();
    assert.deepEqual(looked.slice(0, 3), cleaned.slice(0, 3));
    assert.ok([3, 4, 5].every(index => looked[index]! > cleaned[index]!));
    // The messages without a reply (MOMO-US-412) have an index that holds nothing else.
    await tx.execute(sql`select admin.unanswered()`);
    const waiting = await scans();
    assert.deepEqual(waiting.slice(0, 3), looked.slice(0, 3));
    assert.ok(waiting[6]! > looked[6]!);
  });
});

test('507 · 用量、反馈、删除进度和设置', async t => {
  const prices = new Map([
    ['qwen-test', { input: 2, output: 4 }],
    ['speech-test', { input: 3, output: 3 }]
  ]);
  const { signIn, user } = site(t, { prices });
  const admin = await signIn('admin');
  const someone = await user();
  const add = (purpose: string, version: string, outcome: string, input: any, output: any, characters: any) =>
    rows(sql`insert into call_attempts(id,user_id,operation,purpose,version,outcome,input_tokens,output_tokens,characters,timezone,day,estimate,reserved_at)
      values (gen_random_uuid(),${someone.id},${crypto.randomUUID()},${purpose},${version},${outcome},${input},${output},${characters},'Asia/Shanghai','2026-12-24',1,now())`);
  await add('generation', 'aliyun/qwen-test/primary', 'success', 1000, 500, null);
  await add('generation', 'aliyun/qwen-test/primary', 'unknown', null, null, null);
  await add('speech', 'minimax/speech-test/x', 'success', null, null, 200);
  await add('speech', 'minimax/other-test/x', 'success', null, null, 200);
  const { rows: usage, priced } = (await admin('/usage')).body;
  const of = (model: string) => usage.find((row: any) => row.model.includes(model));
  assert.equal(priced, true);
  assert.deepEqual(
    [of('qwen-test').calls, of('qwen-test').unknown, of('qwen-test').input_tokens, of('qwen-test').cost],
    [1, 1, 1000, 0.004]
  );
  assert.equal(of('speech-test').cost, 0.06);
  assert.equal(of('other-test').cost, null);

  const before = (await admin('/settings')).body;
  assert.equal(before.worker, undefined);
  assert.ok(before.api.at);
  assert.doesNotMatch(JSON.stringify(before), /password|api_?key|secret|postgres:\/\//i);
  const earlier = (await admin('/feedback')).body;
  await say(someone.page, '说一句普通的话');
  const reply = (await answered(someone.id)).reply_id;
  const note = '只有本人写的说明';
  const put = { method: 'PUT', body: { category: 'wrong_memory', note } };
  assert.equal((await someone.page(`/replies/${reply}/feedback`, put)).status, 200);
  const counted = await admin('/feedback');
  assert.equal(counted.body.categories.wrong_memory, earlier.categories.wrong_memory + 1);
  assert.equal(counted.body.delivered, earlier.delivered + 1);
  assert.ok(![note, someone.name, '说一句普通的话'].some(text => counted.text.includes(text)));
  const { revision } = (await someone.page('/deletions/preview', { body: { key: 'all' } })).body;
  await someone.page('/deletions', { body: { key: 'all', revision } });
  const [deletion] = (await admin('/deletions')).body;
  assert.deepEqual(Object.keys(deletion.stages).sort(), ['backup', 'external', 'online']);
  assert.equal(deletion.everything, true);
  assert.ok(!JSON.stringify((await admin('/deletions')).body).includes(someone.name));
});
