import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { signupNoticeVersion } from '@meetmomo/momo-contract';
import { buildExport, connect, asUser, sql } from '@meetmomo/momo-database';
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

function site(t: TestContext, { signup = true, pool = 4 } = {}) {
  const db = connect(process.env.DATABASE_URL, pool);
  t.after(() => db.$client.end());
  const engine = createEngine(db, { generate: async () => '好' } as any, () => true);
  engine.hosted = true;
  const clock = { now: today };
  engine.clock = () => clock.now;
  const login = { local: true as const, key: randomUUID(), server: { idleMs: 3_600_000, maxMs: 3_600_000, signup } };
  const app = chatRoutes(engine, login, () => {});
  const request = (path: string, body?: unknown, { source = '203.0.113.1', cookie = '' } = {}) =>
    asTest(
      app.request(path, {
        method: body === undefined ? 'GET' : 'POST',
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

test('404.8 · 命令说出是哪一条没满足', () => {
  const ready = { checks: true, trial: false, transcription: { own: 'http://asr' }, devices: { mode: 'on' } };
  assert.deepEqual(signupBlockers(ready), []);
  assert.match(signupBlockers({ ...ready, checks: false })[0], /安全检查没有打开/);
  assert.match(signupBlockers({ ...ready, trial: true })[0], /还在试用/);
  assert.match(signupBlockers({ ...ready, transcription: { external: {} } })[0], /语音识别还在用外部接口/);
  assert.match(signupBlockers({ ...ready, devices: { mode: 'trial' } })[0], /小智设备还开着试用/);
  assert.equal(signupBlockers({ checks: false, trial: true, transcription: { external: {} } }).length, 3);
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
      emergency_contact: { name: '小林', phone: '+86 138 0000 0000' },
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
