import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { signupNoticeVersion } from '@meetmomo/momo-contract';
import { buildExport, connect, asUser, sql } from '@meetmomo/momo-database';
import { keep } from '@meetmomo/momo-probe/secret';
import { asTest } from './fixture.ts';
import { chatRoutes } from '../dist/chat/routes.js';
import { createEngine } from '../dist/chat/engine.js';
import { ageOn, signupBlockers } from '../dist/chat/signup.js';
import { sourceOf } from '../dist/chat/login-limit.js';

// MOMO-US-404, over HTTP as the proxy passes it on. The operator connection stands for the server command.
const operator = connect(process.env.TEST_OPERATOR_URL, 2);
const rows = async (statement: any): Promise<any[]> => (await operator.execute(statement)).rows;
const setSwitch = (name: string, on: boolean) => rows(sql`select admin.set_switch(${name},${on})`);
const issue = async (uses = 1, days = 1) =>
  (await rows(sql`select id,code from admin.issue_invitation(null,'服务器命令',${uses},${days})`))[0] as {
    id: string;
    code: string;
  };
const used = async (id: string) => (await rows(sql`select used from admin.invitations where id=${id}`))[0].used;
const newName = () => `u${randomUUID().slice(0, 12)}`;
const today = new Date('2026-12-24T04:00:00Z');

test.after(() => operator.$client.end());

function site(
  t: TestContext,
  { signup = true, pool = 4 }: { signup?: boolean | 'anyone' | (() => boolean); pool?: number } = {}
) {
  const db = connect(process.env.DATABASE_URL, pool);
  t.after(() => db.$client.end());
  const engine = createEngine(db, { generate: async () => '好' } as any, () => true);
  engine.hosted = true;
  const clock = { now: today };
  engine.clock = () => clock.now;
  const login = { local: true as const, key: randomUUID(), server: { idleMs: 3_600_000, maxMs: 3_600_000, signup } };
  const app = chatRoutes(engine, login, () => {});
  const request = (path: string, body?: unknown, { source = '203.0.113.1', cookie = '', method = '' } = {}) =>
    asTest(
      app.request(path, {
        method: method || (body === undefined ? 'GET' : 'POST'),
        headers: { 'X-Momo': 'chat', 'Content-Type': 'application/json', 'X-Forwarded-For': source, cookie },
        body: body === undefined ? undefined : JSON.stringify(body)
      })
    );
  const form = (invitation: string, change: Record<string, unknown> = {}) => ({
    invitation,
    user: newName(),
    password: 'sample-password',
    birthDate: '1990-05-06',
    contact: { name: '小林', phone: '+86 138 0000 0000' },
    notice: signupNoticeVersion,
    agreed: true,
    timezone: 'Asia/Shanghai',
    ...change
  });
  return { db, request, form, clock };
}
const exists = async (name: string) =>
  !!(await rows(sql`select 1 from accounts where user_id=${`local:${name}`}`)).length;
const registration = async (name: string) =>
  (await rows(sql`select * from registrations where user_id=${`local:${name}`}`))[0];

test('404.8 · 总开关默认关着；条件不满足时开着也不行；开、关都留记录', async t => {
  const { request, form } = site(t);
  const { code, id } = await issue(5);
  assert.deepEqual(await rows(sql`select name,enabled from admin.switches order by name`), [
    { name: 'debug', enabled: false },
    { name: 'registration', enabled: false }
  ]);
  const closed = await request('/register', form(code));
  assert.equal(closed.status, 403);
  assert.deepEqual(await closed.json(), { error: 'closed' });
  assert.deepEqual(await (await request('/register')).json(), { open: false, notice: signupNoticeVersion });

  await setSwitch('registration', true);
  // The settings of this server are not ready, whatever the switch says.
  const unready = site(t, { signup: false });
  assert.equal((await unready.request('/register', unready.form(code))).status, 403);
  assert.equal((await (await unready.request('/register')).json()).open, false);
  assert.equal(await used(id), 0);

  assert.equal((await request('/register', form(code))).status, 201);
  await setSwitch('registration', false);
  assert.equal((await request('/register', form(code))).status, 403);
  assert.equal(await used(id), 1);
  const log = await rows(sql`select operator_name,detail from admin.audit where action='switch' order by at`);
  assert.deepEqual(log.slice(-2), [
    { operator_name: '服务器命令', detail: { from: false, to: true } },
    { operator_name: '服务器命令', detail: { from: true, to: false } }
  ]);
  await setSwitch('registration', true);
});

// A server that has everything signup asks for. `write` changes one of its files, or takes it away.
function prepared(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'momo-evidence-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const template = (name: string) => readFileSync(new URL(`../../../deploy/server/${name}`, import.meta.url), 'utf8');
  const write = (name: string, value?: unknown) =>
    value === undefined
      ? rmSync(join(folder, name), { force: true })
      : writeFileSync(join(folder, name), typeof value === 'string' ? value : JSON.stringify(value));
  let person = 0;
  const files = {
    'oncall.json': template('oncall.example.json').replaceAll('待定', () => `真名${++person}`),
    // However long ago: it stays good until there is another group.
    'duty.json': { at: '2026-11-02T00:00:00Z', group: 'a'.repeat(64) },
    'offsite.json': { at: new Date(today.getTime() - 3_600_000).toISOString() },
    '409.json': {
      ...JSON.parse(template('evaluation.example.json')),
      passed: true,
      date: '2026-12-23',
      decidedBy: '林某',
      report: '评测记录第 3 版',
      reply: { model: 'reply-1' },
      safety: { model: 'guard-1', digest: '0123456789abcdef' }
    }
  };
  for (const [name, value] of Object.entries(files)) write(name, value);
  const settings = {
    checks: true,
    trial: false,
    transcription: { own: 'http://asr' },
    devices: { mode: 'on' },
    oncall: { plan: join(folder, 'oncall.json') },
    support: { line: { checked: '2026-12-01' } },
    models: { reply: { model: 'reply-1' }, safety: { own: { model: 'guard-1', digest: '0123456789ab' } } },
    evidence: folder
  };
  return { settings, files, write, template };
}

test('404.8 · 命令说出是哪一条没满足', t => {
  const ready = prepared(t).settings;
  const blockers = (change: object) => signupBlockers({ ...ready, ...change }, today);
  assert.deepEqual(blockers({}), []);
  assert.match(blockers({ checks: false })[0], /安全检查没有打开/);
  assert.match(blockers({ trial: true })[0], /还在试用/);
  assert.match(blockers({ transcription: { external: {} } })[0], /语音识别还在用外部接口/);
  assert.match(blockers({ devices: { mode: 'trial' } })[0], /小智设备还开着试用/);
  assert.equal(blockers({ checks: false, trial: true, transcription: { external: {} } }).length, 3);
  assert.match(blockers({ signup: 'open' })[0], /谁都可以注册/);
});

test('206.5 · 缺值班表、测试通知、热线、异地备份或 409 结论，只说缺的那一项；模板原样放上去不算', t => {
  const { settings, files, write, template } = prepared(t);
  const only = (said: RegExp, change: object = {}) => {
    const found = signupBlockers({ ...settings, ...change }, today);
    assert.equal(found.length, 1, `${said} ${found.join()}`);
    assert.match(found[0]!, said);
  };
  only(/没有核对过的求助热线/, { support: {} });
  const hours = (count: number) => ({ at: new Date(today.getTime() - count * 3_600_000).toISOString() });
  const conclusion = (change: object) => ({ ...files['409.json'], ...change });
  const cases: [keyof typeof files, unknown, RegExp][] = [
    ['oncall.json', undefined, /没有值班表/],
    ['oncall.json', template('oncall.example.json'), /没有值班表/],
    ['duty.json', undefined, /值班群还没有收到过测试通知/],
    ['duty.json', '{', /值班群还没有收到过测试通知/],
    ['duty.json', { group: 'a'.repeat(64) }, /值班群还没有收到过测试通知/],
    ['offsite.json', undefined, /没有成功的异地备份/],
    ['offsite.json', '{', /没有成功的异地备份/],
    ['offsite.json', { at: '昨天' }, /没有成功的异地备份/],
    ['offsite.json', hours(37), /没有成功的异地备份/],
    // Written by a clock that is wrong, so nobody knows how old it is.
    ['offsite.json', hours(-48), /没有成功的异地备份/],
    ['409.json', undefined, /没有外部模型评测（409）的结论/],
    ['409.json', template('evaluation.example.json'), /不是通过/],
    ['409.json', conclusion({ passed: 'true' }), /不是通过/],
    ['409.json', conclusion({ decidedBy: '待定' }), /没填完整/],
    ['409.json', conclusion({ report: '' }), /没填完整/],
    ['409.json', conclusion({ date: '2027-01-01' }), /没填完整/],
    ['409.json', conclusion({ reply: { model: 'reply-2' } }), /测的不是现在用的模型/],
    ['409.json', conclusion({ safety: { model: 'guard-1', digest: 'fedcba987654' } }), /测的不是现在用的模型/],
    ['409.json', conclusion({ safety: { model: 'guard-1', digest: '0' } }), /测的不是现在用的模型/]
  ];
  for (const [name, value, said] of cases) {
    write(name, value);
    only(said);
    write(name, files[name]);
  }
  only(/测的不是现在用的模型/, { models: { reply: { model: 'reply-1' } } });
  assert.equal(signupBlockers({ ...settings, oncall: undefined, support: undefined, evidence: undefined }).length, 5);
});

test('206.5 · 开放以后少一项，新的注册马上被拒绝，不用重启；补上以后又可以', async t => {
  const { settings, files, write } = prepared(t);
  const { request, form } = site(t, { signup: () => !signupBlockers(settings, today).length });
  const { code, id } = await issue(5);
  await setSwitch('registration', true);
  const attempt = async () => (await request('/register', form(code))).status;
  const open = async () => (await (await request('/register')).json()).open;
  assert.deepEqual([await open(), await attempt()], [true, 201]);
  for (const name of Object.keys(files) as (keyof typeof files)[]) {
    write(name);
    assert.deepEqual([await open(), await attempt()], [false, 403], name);
    write(name, files[name]);
    assert.equal(await open(), true, name);
  }
  assert.equal(await used(id), 1);
  assert.equal(await attempt(), 201);
});

test('404.10 · 调试时谁都可以注册：只要账号名、口令和同意，总开关照样管用，一个来源一小时最多试 20 次', async t => {
  const { request, clock } = site(t, { signup: 'anyone' });
  const form = (change: object = {}) => ({
    user: newName(),
    password: 'sample-password',
    notice: signupNoticeVersion,
    agreed: true,
    timezone: 'Asia/Shanghai',
    ...change
  });
  const from = (source: string, body: object) => request('/register', body, { source });
  await setSwitch('registration', false);
  assert.deepEqual(await (await request('/register')).json(), {
    open: false,
    notice: signupNoticeVersion,
    anyone: true
  });
  const early = await from('192.0.2.1', form());
  assert.equal(early.status, 403);
  assert.deepEqual(await early.json(), { error: 'closed' });
  await setSwitch('registration', true);
  assert.equal((await (await request('/register')).json()).open, true);

  const body = form();
  const made = await from('192.0.2.1', body);
  assert.equal(made.status, 201);
  const cookie = made.headers.get('set-cookie')!.split(';')[0];
  assert.equal((await request('/conversations', {}, { cookie })).status, 201);
  const row = await registration(body.user);
  assert.deepEqual(
    [row.origin, row.invitation_id, row.birth_year, row.contact_name, row.notice_version, row.tester],
    ['open', null, null, null, signupNoticeVersion, false]
  );
  assert.equal((await request('/login', { user: body.user, password: body.password })).status, 200);

  for (const [change, status] of [
    [{ user: body.user }, 409],
    [{ agreed: false }, 400],
    [{ agreed: undefined }, 400],
    [{ password: 'short' }, 400],
    [{ user: '小林' }, 400],
    [{ notice: '2020-01-01' }, 403],
    [{ invitation: 'AAAA-BBBB-CCCC-DDDD' }, 400]
  ] as const)
    assert.equal((await from('192.0.2.2', form(change))).status, status, JSON.stringify(change));

  // A taken name counts like any other try.
  for (let i = 0; i < 20; i++) assert.equal((await from('192.0.2.3', form({ user: body.user }))).status, 409);
  assert.equal((await from('192.0.2.3', form())).status, 429);
  assert.equal((await from('192.0.2.4', form())).status, 201);
  clock.now = new Date(today.getTime() + 60 * 60_000 + 1);
  assert.equal((await from('192.0.2.3', form())).status, 201);
});

test('404.1 · 注册成功后直接能用，记下邀请、说明版本和时间，不留完整生日，也不存邀请码', async t => {
  const { request, form } = site(t);
  const { code, id } = await issue();
  // People type what they see: lower case, spaces, and O for 0.
  const typed = code.toLowerCase().replaceAll('-', ' ').replaceAll('0', 'o');
  const body = form(typed);
  const made = await request('/register', body);
  assert.equal(made.status, 201);
  const cookie = made.headers.get('set-cookie')!.split(';')[0];
  assert.equal((await request('/conversations', {}, { cookie })).status, 201);
  const row = await registration(body.user);
  assert.equal(row.invitation_id, id);
  assert.equal(row.birth_year, 1990);
  assert.equal(row.notice_version, signupNoticeVersion);
  assert.ok(Math.abs(Date.now() - new Date(row.agreed_at).getTime()) < 60_000);
  assert.doesNotMatch(JSON.stringify(row), /05-06/);
  const stored = JSON.stringify(await rows(sql`select i.*,a.* from admin.invitations i, admin.audit a`));
  assert.ok(!stored.includes(code));
});

test('404.2 · 不存在、过期、用完、作废的码答复相同，也看不出账号名有没有人用', async t => {
  const { request, form } = site(t);
  const [expired, spent, revoked, good] = await Promise.all([issue(), issue(), issue(), issue(2)]);
  await rows(sql`update admin.invitations set expires_at=now()-interval '1 second' where id=${expired!.id}`);
  const first = form(spent!.code);
  assert.equal((await request('/register', first)).status, 201);
  await rows(sql`select admin.revoke_invitation(null,'服务器命令',${revoked!.id})`);
  for (const code of ['NOPE-NOPE-NOPE-NOPE', expired!.code, spent!.code, revoked!.code])
    for (const user of [newName(), first.user]) {
      const refused = await request('/register', form(code, { user }), { source: '203.0.113.2' });
      assert.equal(refused.status, 403);
      assert.deepEqual(await refused.json(), { error: 'invitation' });
      if (user !== first.user) assert.equal(await exists(user), false);
    }
  // AC3, second half: a taken name gives the use back.
  assert.equal((await request('/register', form(good!.code, { user: first.user }))).status, 409);
  assert.equal(await used(good!.id), 0);
});

test('404.3 · 只剩一次的码，同时来的人里只有一个注册成功', async t => {
  const { request, form } = site(t, { pool: 8 });
  const { code, id } = await issue();
  const statuses = await Promise.all(
    Array.from(
      { length: 6 },
      async (_, i) => (await request('/register', form(code), { source: `198.51.100.${i}` })).status
    )
  );
  assert.deepEqual(statuses.sort(), [201, 403, 403, 403, 403, 403]);
  assert.equal(await used(id), 1);
});

test('404.4 · 差一天满 18 岁也不行，当天生日可以；被拒绝的什么都不留', async t => {
  const { request, form } = site(t);
  const { code, id } = await issue(2);
  const young = form(code, { birthDate: '2008-12-25' });
  const refused = await request('/register', young);
  assert.equal(refused.status, 403);
  assert.deepEqual(await refused.json(), { error: 'adults_only' });
  assert.equal(await exists(young.user), false);
  assert.equal(await used(id), 0);
  assert.equal((await request('/register', form(code, { birthDate: '2008-12-24' }))).status, 201);

  assert.equal(ageOn('2008-02-29', new Date('2026-02-28T12:00:00Z')), 17);
  assert.equal(ageOn('2008-02-29', new Date('2026-03-01T12:00:00Z')), 18);
  // Already tomorrow in Shanghai, still today in New York.
  assert.equal(ageOn('2008-12-25', new Date('2026-12-24T17:00:00Z')), 18);
  assert.equal(ageOn('2008-12-25', new Date('2026-12-24T17:00:00Z'), 'America/New_York'), 17);
});

test('404.5 · 不同意、缺紧急联系人、说明不是现在这一版，都建不出账号', async t => {
  const { request, form } = site(t);
  const { code, id } = await issue(5);
  const cases: [Record<string, unknown>, number][] = [
    [{ agreed: false }, 400],
    [{ agreed: undefined }, 400],
    [{ contact: undefined }, 400],
    [{ contact: { name: ' ', phone: '13800000000' } }, 400],
    [{ contact: { name: '小林', phone: '没有' } }, 400],
    [{ birthDate: '1990-02-30' }, 400],
    [{ birthDate: '1800-01-01' }, 400],
    [{ password: 'short' }, 400],
    [{ notice: '2020-01-01' }, 403],
    [{ register: true }, 400]
  ];
  for (const [change, status] of cases) {
    const body = form(code, change);
    assert.equal((await request('/register', body)).status, status, JSON.stringify(change));
    assert.equal(await exists(body.user), false);
  }
  // The old way in stays closed, and says nothing about the name.
  assert.equal((await request('/login', { user: newName(), password: 'sample-password', register: true })).status, 403);
  assert.equal(await used(id), 0);
});

test('404.6 · 一个来源用错 10 次就要等，别的来源不受影响，伪造的地址不算数', async t => {
  const { request, form, clock } = site(t);
  const { code } = await issue(5);
  const guess = (source: string) => request('/register', form('AAAA-BBBB-CCCC-DDDD'), { source });
  // The proxy writes the last entry itself. What comes before is whatever the visitor claimed.
  for (let i = 0; i < 10; i++) assert.equal((await guess(`10.0.0.${i}, 203.0.113.50`)).status, 403);
  assert.equal((await guess('10.9.9.9, 203.0.113.50')).status, 429);
  assert.equal((await request('/register', form(code), { source: '203.0.113.50' })).status, 429);
  assert.equal((await request('/register', form(code), { source: '203.0.113.51' })).status, 201);
  clock.now = new Date(today.getTime() + 15 * 60_000 + 1);
  assert.equal((await request('/register', form(code), { source: '203.0.113.50' })).status, 201);

  assert.equal(sourceOf('2001:db8:1:2:aaaa::1'), sourceOf('2001:db8:1:2:bbbb::2'));
  assert.notEqual(sourceOf('2001:db8:1:2::1'), sourceOf('2001:db8:1:3::1'));
  assert.equal(sourceOf('::ffff:203.0.113.9'), '203.0.113.9');
  assert.equal(sourceOf(undefined), 'unknown');
});

test('404.9 · 别人从另一个来源输错口令，本人照样能登录', async t => {
  const { request, form } = site(t);
  const { code } = await issue();
  const { user, password } = form(code);
  assert.equal((await request('/register', form(code, { user, password }))).status, 201);
  const attack = (secret: string) => request('/login', { user, password: secret }, { source: '203.0.113.66' });
  for (let i = 0; i < 10; i++) assert.equal((await attack('wrong-password')).status, 401);
  assert.equal((await attack(password)).status, 429);
  assert.equal((await request('/login', { user, password }, { source: '203.0.113.67' })).status, 200);
});

test('404.9 · 太常见或者和账号名太像的口令，注册、改口令和找回都不收；以前设过的照样能登录', async t => {
  const { request, form } = site(t);
  const { code, id } = await issue();
  const body = form(code);
  const old = '12345678';
  const weak = [old, '88888888', 'Password', body.user, `${body.user}123`];
  const refused = async (answer: ReturnType<typeof request>, what: string) => {
    const { status } = await answer;
    assert.deepEqual([status, await (await answer).json()], [400, { error: 'weak_password' }], what);
  };
  for (const password of weak) await refused(request('/register', { ...body, password }), password);
  // None of them used up the invitation, and nothing was created.
  assert.equal(await used(id), 0);
  const made = await request('/register', body);
  assert.equal(made.status, 201);
  const cookie = made.headers.get('set-cookie')!.split(';')[0]!;
  const recovery = (await (await request('/recovery-code', {}, { cookie })).json()).code;
  for (const next of weak) {
    await refused(request('/password', { current: body.password, next }, { cookie }), next);
    await refused(request('/recover', { user: body.user, code: recovery, next }), next);
  }
  // Somebody who chose one before this rule is not shut out. None of the tries above counted as a guess either.
  const { salt, key } = await keep(old);
  await rows(sql`update local_credentials set salt=${salt},verifier=${key} where user_id=${`local:${body.user}`}`);
  assert.equal((await request('/login', { user: body.user, password: old })).status, 200);
});

test('404.7 · 注册以后能看、能换紧急联系人，写错的不收，不能留空，别的账号读不到；恢复登记里没有名字和号码', async t => {
  const { request, form } = site(t);
  const { code } = await issue(2);
  const join = async (body: ReturnType<typeof form>) => {
    const made = await request('/register', body);
    assert.equal(made.status, 201);
    const cookie = made.headers.get('set-cookie')!.split(';')[0]!;
    return {
      user: `local:${body.user}`,
      read: async () => (await request('/contact', undefined, { cookie })).json(),
      put: async (contact: unknown, agreed: unknown = true) =>
        (await request('/contact', { contact, agreed }, { cookie, method: 'PUT' })).status,
      state: async () => (await (await request('/conversations', undefined, { cookie })).json()).contact
    };
  };
  const mine = await join(form(code));
  const other = await join(form(code, { contact: { name: '小陈', phone: '13911112222' } }));
  const first = { name: '小林', phone: '+86 138 0000 0000', changed_at: null, check: false };
  const theirs = { name: '小陈', phone: '13911112222', changed_at: null, check: false };
  assert.deepEqual([await mine.read(), await other.read(), await mine.state()], [first, theirs, 'given']);
  assert.equal((await request('/contact')).status, 401);

  const wrong: [unknown, unknown?][] = [
    [{ name: '小周', phone: '12' }],
    [{ name: '小周', phone: '没有' }],
    [{ name: '小周', phone: '' }],
    [{ name: ' ', phone: '13700001111' }],
    [{ name: '小周' }],
    [null],
    [{ name: '小周', phone: '13700001111' }, false]
  ];
  for (const [contact, agreed] of wrong) assert.equal(await mine.put(contact, agreed), 400, JSON.stringify(contact));
  assert.deepEqual(await mine.read(), first);

  const records = async () => (await rows(sql`select record from recovery.journal order by seq`)).map(r => r.record);
  const before = (await records()).length;
  assert.equal(await mine.put({ name: '小周', phone: '137 0000 1111' }), 204);
  const now = await mine.read();
  assert.deepEqual([now.name, now.phone, now.check], ['小周', '137 0000 1111', false]);
  assert.ok(Date.now() - Date.parse(now.changed_at) < 60_000);
  assert.deepEqual(await other.read(), theirs);
  // The same one again is no change.
  assert.equal(await mine.put({ name: '小周', phone: '137 0000 1111' }), 204);
  assert.deepEqual(await mine.read(), now);
  const register = await records();
  assert.deepEqual(
    register.slice(before).map(record => JSON.parse(record)),
    [{ op: 'contact', data: { user_id: mine.user } }]
  );
  assert.doesNotMatch(register.join(), /小周|小林|137 0000/);

  // A file that was made before names the former one, so it is gone. The same one again changes nothing in it.
  await rows(
    sql`insert into exports(id,user_id,data_version,expires_at,body) values(${randomUUID()},${mine.user},1,now()+interval '1 day','{"name":"小周"}')`
  );
  const gone = async () =>
    (await rows(sql`select body is null and revoked_at is not null as gone from exports where user_id=${mine.user}`))[0]
      .gone;
  assert.equal(await mine.put({ name: '小周', phone: '137 0000 1111' }), 204);
  assert.equal(await gone(), false);
  assert.equal(await mine.put({ name: '小周', phone: '137 0000 2222' }), 204);
  assert.equal(await gone(), true);

  // Somebody who was never asked for one has nothing to replace, and is not asked now.
  await rows(
    sql`update registrations set origin='open',contact_name=null,contact_phone=null where user_id=${other.user}`
  );
  assert.equal(await other.put({ name: '小周', phone: '13700001111' }), 404);
  assert.deepEqual([await other.read(), await other.state()], [{ error: 'unavailable' }, undefined]);
});

test('404.7 · 导出里有年份、联系人和同意记录，全部删除后清空，别的角色读不到', async t => {
  const { db, request, form } = site(t);
  const { code, id } = await issue();
  const body = form(code);
  const made = await request('/register', body);
  const cookie = made.headers.get('set-cookie')!.split(';')[0];
  const user = `local:${body.user}`;
  const ticket = randomUUID();
  await asUser(db, user, tx =>
    tx.execute(
      sql`insert into exports(id,user_id,data_version,expires_at) values(${ticket},${user},1,now()+interval '1 day')`
    )
  );
  const worker = connect(process.env.TEST_WORKER_URL, 1);
  t.after(() => worker.$client.end());
  await asUser(worker, user, tx => buildExport(tx, ticket, new Date()));
  const [file] = await rows(sql`select body from exports where id=${ticket}`);
  assert.deepEqual(
    { ...file.body.registration, agreed_at: undefined },
    {
      origin: 'invited',
      invitation: id,
      birth_year: 1990,
      emergency_contact: { name: '小林', phone: '+86 138 0000 0000', changed_at: null },
      notice_version: signupNoticeVersion,
      agreed_at: undefined
    }
  );
  const plan = await (await request('/deletions/preview', { key: 'all' }, { cookie })).json();
  assert.equal((await request('/deletions', { key: 'all', revision: plan.revision }, { cookie })).status, 201);
  assert.equal(await registration(body.user), undefined);
  assert.ok(!JSON.stringify(await rows(sql`select record from recovery.journal`)).includes('138 0000'));
  for (const statement of [
    sql`select * from admin.invitations`,
    sql`select admin.set_switch('registration',true)`,
    sql`select * from admin.issue_invitation(null,'x',1,1)`
  ])
    await assert.rejects(db.execute(statement));
});
