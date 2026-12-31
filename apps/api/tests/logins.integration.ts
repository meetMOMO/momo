import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';
import { decode, sign } from 'hono/jwt';
import { asUser, connect, isLocalUser, sql } from '@meetmomo/momo-database';
import { fixture, asTest } from './fixture.ts';
import { chatRoutes } from '../dist/chat/routes.js';
import { createEngine } from '../dist/chat/engine.js';
import { deviceToken } from '../dist/chat/logins.js';
import { openSession } from '../dist/chat/store.js';

// MOMO-US-601: phones and devices log in on their own, and one can be stopped without touching the others.
async function setup(t: TestContext) {
  const { db, provider } = await fixture(t);
  const key = randomUUID();
  const engine = createEngine(db, provider, isLocalUser);
  const app = chatRoutes(engine, { local: true, key, server: { idleMs: 86_400_000, maxMs: 5 * 86_400_000 } }, () => {});
  const request = (path: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}) =>
    asTest(
      app.request(path, {
        method,
        headers: { 'X-Momo': 'chat', 'Content-Type': 'application/json', ...headers },
        body: body === undefined ? undefined : JSON.stringify(body)
      })
    );
  const { createAccount } = await import('../dist/chat/local-account.js');
  const name = `u${randomUUID().slice(0, 12)}`;
  const password = randomUUID();
  await createAccount(db, name, password);
  const user = `local:${name}`;
  const query = statement => asUser(db, user, async tx => (await tx.execute(statement)).rows as any[]);
  const phone = async (type = 'ios', label = '我的手机') => {
    const res = await request('/login', 'POST', { user: name, password, app: { type, name: label } });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('set-cookie'), null);
    return res.json();
  };
  const page = async () => {
    const res = await request('/login', 'POST', { user: name, password });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { user });
    return { cookie: res.headers.get('set-cookie')!.split(';')[0] };
  };
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });
  const refresh = (token: string) => request('/login/refresh', 'POST', { refresh: token });
  return { db, engine, key, name, password, user, request, query, phone, page, as, refresh };
}

test('手机登录拿到令牌，没有 Cookie；网页照旧用 Cookie', async t => {
  const { request, phone, page, as } = await setup(t);
  const tokens = await phone();
  assert.equal((await request('/conversations', 'GET', undefined, as(tokens.access))).status, 200);
  assert.equal((await request('/conversations', 'GET', undefined, await page())).status, 200);
  // 更换令牌不能当访问令牌用，反过来也不行。
  assert.equal((await request('/conversations', 'GET', undefined, as(tokens.refresh))).status, 401);
  assert.equal((await request('/login/refresh', 'POST', { refresh: tokens.access })).status, 401);
});

test('两个请求同时换令牌都成功，用过新的之后旧的作废，偷来的旧令牌会让这次登录整个失效', async t => {
  const { request, phone, page, as, refresh, query } = await setup(t);
  const [tokens, other] = [await phone(), await phone('android', '旧手机')];
  const web = await page();
  const both = await Promise.all([refresh(tokens.refresh), refresh(tokens.refresh)]);
  assert.deepEqual(
    both.map(r => r.status),
    [200, 200]
  );
  const [first, second] = await Promise.all(both.map(r => r.json()));
  assert.equal(first.refresh, second.refresh);
  // 新的一对还没用过：换令牌的响应丢了也不会被踢出去。
  assert.equal((await refresh(tokens.refresh)).status, 200);
  assert.equal((await request('/conversations', 'GET', undefined, as(first.access))).status, 200);
  await query(sql`update login_sessions set refresh_seen=refresh_seen-interval '1 minute' where refresh_no=1`);
  assert.equal((await refresh(tokens.refresh)).status, 401);
  // 分不清是谁的那一份，所以刚换到的也不能用了。别的登录不受影响。
  assert.equal((await refresh(first.refresh)).status, 401);
  assert.equal((await request('/conversations', 'GET', undefined, as(first.access))).status, 401);
  assert.equal((await request('/conversations', 'GET', undefined, as(other.access))).status, 200);
  assert.equal((await request('/conversations', 'GET', undefined, web)).status, 200);
});

test('新令牌第一次用在哪个地址都算用过，旧的随后就作废，但只是查看不会延长登录', async t => {
  const { request, phone, as, refresh, query } = await setup(t);
  const tokens = await phone();
  const { id } = await (await request('/conversations', 'POST', {}, as(tokens.access))).json();
  const next = await (await refresh(tokens.refresh)).json();
  const [before] = await query(sql`select expires from login_sessions`);
  assert.equal((await request(`/conversations/${id}/turns`, 'GET', undefined, as(next.access))).status, 200);
  const [after] = await query(sql`select expires,refresh_seen from login_sessions`);
  assert.ok(after.refresh_seen);
  assert.equal(String(after.expires), String(before.expires));
  await query(sql`update login_sessions set refresh_seen=refresh_seen-interval '1 minute'`);
  assert.equal((await refresh(tokens.refresh)).status, 401);
});

test('列出已登录的设备，改名，停掉其中一台', async t => {
  const { request, phone, page, as } = await setup(t);
  const [ios, android, web] = [await phone(), await phone('android', '备用机'), await page()];
  const list = async (headers: Record<string, string>) =>
    (await request('/sessions', 'GET', undefined, headers)).json();
  const logins = await list(web);
  assert.deepEqual(logins.map(l => [l.client, l.name, l.current]).sort(), [
    ['android', '备用机', false],
    ['ios', '我的手机', false],
    ['web', null, true]
  ]);
  assert.equal(logins[0].current, true);
  assert.deepEqual(Object.keys(logins[0]).sort(), ['client', 'created_at', 'current', 'id', 'last_used', 'name']);
  const target = logins.find(l => l.client === 'ios').id;
  assert.equal((await request(`/sessions/${target}`, 'PUT', { name: '  书房  ' }, web)).status, 204);
  assert.equal((await list(web)).find(l => l.id === target).name, '书房');
  assert.equal((await request(`/sessions/${target}`, 'PUT', { name: 'a\nb' }, web)).status, 400);
  assert.equal((await request(`/sessions/${target}`, 'DELETE', undefined, as(android.access))).status, 204);
  assert.equal((await request('/conversations', 'GET', undefined, as(ios.access))).status, 401);
  assert.equal((await request('/conversations', 'GET', undefined, as(android.access))).status, 200);
  assert.equal((await request(`/sessions/${target}`, 'DELETE', undefined, web)).status, 404);
});

test('别的账号停不掉也改不了，设备令牌进不来，Cookie 和令牌不能一起用', async t => {
  const mine = await setup(t);
  const theirs = await setup(t);
  const tokens = await mine.phone();
  const id = JSON.parse(Buffer.from(tokens.access.split('.')[1], 'base64url').toString()).jti;
  const outsider = await theirs.page();
  assert.equal((await theirs.request(`/sessions/${id}`, 'DELETE', undefined, outsider)).status, 404);
  assert.equal((await theirs.request(`/sessions/${id}`, 'PUT', { name: '抢走' }, outsider)).status, 404);
  const device = randomUUID();
  await openSession(mine.db, mine.user, device, new Date(Date.now() + 60_000), 'unknown', undefined, undefined, {
    type: 'device',
    name: '客厅'
  });
  const token = mine.as(await deviceToken(mine.key, mine.user, device));
  for (const [path, method] of [
    ['/conversations', 'GET'],
    ['/memory', 'GET'],
    ['/sessions', 'GET'],
    ['/exports', 'POST'],
    ['/deletions/preview', 'POST'],
    ['/password', 'POST']
  ])
    assert.equal((await mine.request(path, method, method === 'GET' ? undefined : {}, token)).status, 401, path);
  const web = await mine.page();
  assert.equal((await mine.request('/conversations', 'POST', {}, { ...web, ...mine.as(tokens.access) })).status, 400);
  assert.equal(
    (await mine.request('/conversations', 'POST', {}, { ...mine.as(tokens.access), 'Sec-Fetch-Site': 'cross-site' }))
      .status,
    403
  );
});

test('改口令后其他登录全部失效，当前网页保留', async t => {
  const { request, phone, page, as, refresh, password, query } = await setup(t);
  const [tokens, web] = [await phone(), await page()];
  assert.equal((await request('/password', 'POST', { current: password, next: randomUUID() }, web)).status, 204);
  assert.equal((await request('/conversations', 'GET', undefined, as(tokens.access))).status, 401);
  assert.equal((await refresh(tokens.refresh)).status, 401);
  assert.equal((await request('/conversations', 'GET', undefined, web)).status, 200);
  assert.deepEqual(await query(sql`select client from login_sessions`), [{ client: 'web' }]);
});

// MOMO-US-609: a signed-in phone lets the person's watch in with a code that works once.
async function handing(t: TestContext) {
  const lab = await setup(t);
  type Phone = { access: string; refresh: string; login: string };
  const ask = ({ refresh }: Phone) => lab.request('/sessions/handoff', 'POST', { refresh });
  // 和手机一样：要到码的同时换到新的一对令牌，存下来。
  const code = async (mine: Phone): Promise<string> => {
    const res = await ask(mine);
    assert.equal(res.status, 201);
    const { code, expires, tokens } = await res.json();
    assert.deepEqual([tokens.login, tokens.refresh === mine.refresh], [mine.login, false]);
    Object.assign(mine, tokens);
    assert.match(code, /^[0-9a-f]{64}$/);
    const left = Date.parse(expires) - lab.engine.clock().getTime();
    assert.ok(left > 110_000 && left <= 120_000);
    return code;
  };
  const redeem = (code: string, more: object = {}) =>
    lab.request('/login/handoff', 'POST', { code, app: { type: 'ios', name: 'Apple Watch' }, ...more });
  return { ...lab, ask, code, redeem };
}

test('609.2 · 手机要一个码，手表用它登录：是单独的一次登录，手机退出后还能用，也能单独停掉', async t => {
  const { request, phone, as, refresh, code, redeem, user, query } = await handing(t);
  const mine = await phone();
  const res = await redeem(await code(mine), { timezone: 'Asia/Shanghai' });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('set-cookie'), null);
  const watch = await res.json();
  assert.deepEqual(Object.keys(watch).sort(), Object.keys(mine).sort());
  assert.equal(watch.user, user);
  assert.notEqual(watch.login, mine.login);
  const logins = await (await request('/sessions', 'GET', undefined, as(mine.access))).json();
  assert.deepEqual(
    logins.map(l => [l.id, l.client, l.name, l.current]).sort(),
    [
      [mine.login, 'ios', '我的手机', true],
      [watch.login, 'ios', 'Apple Watch', false]
    ].sort()
  );
  assert.deepEqual(await query(sql`select timezone from accounts`), [{ timezone: 'Asia/Shanghai' }]);
  assert.equal((await request('/logout', 'POST', undefined, as(mine.access))).status, 204);
  const next = await (await refresh(watch.refresh)).json();
  assert.equal(next.login, watch.login);
  assert.equal((await request('/conversations', 'GET', undefined, as(next.access))).status, 200);
  const other = await phone();
  assert.equal((await request(`/sessions/${watch.login}`, 'DELETE', undefined, as(other.access))).status, 204);
  assert.equal((await request('/conversations', 'GET', undefined, as(next.access))).status, 401);
  assert.equal((await refresh(next.refresh)).status, 401);
});

test('609.3 · 码只能用一次，两个请求一起来也只有一个成功；过期、乱写、又要了一个之后的前一个都不行', async t => {
  const { engine, phone, code, redeem, query } = await handing(t);
  const mine = await phone();
  const once = await code(mine);
  const both = await Promise.all([redeem(once), redeem(once)]);
  assert.deepEqual(both.map(r => r.status).sort(), [200, 401]);
  assert.equal((await redeem(once)).status, 401);
  const [before, after] = [await code(mine), await code(mine)];
  assert.equal((await redeem(before)).status, 401);
  assert.equal((await redeem(after)).status, 200);
  const late = await code(mine);
  const { clock } = engine;
  engine.clock = () => new Date(clock().getTime() + 120_001);
  assert.equal((await redeem(late)).status, 401);
  assert.equal((await redeem('0'.repeat(64))).status, 401);
  assert.equal((await redeem('not a code')).status, 400);
  assert.equal((await redeem(await code(mine), { timezone: 'Mars/Base' })).status, 400);
  assert.equal((await query(sql`select 1 from login_sessions where name='Apple Watch'`)).length, 2);
});

test('609.3 · 给码的那台手机退出、被停用或登录过期以后，码也作废', async t => {
  const { request, phone, page, as, code, redeem, query, password } = await handing(t);
  const web = await page();
  for (const end of [
    (mine: any) => request('/logout', 'POST', undefined, as(mine.access)),
    (mine: any) => request(`/sessions/${mine.login}`, 'DELETE', undefined, web),
    (mine: any) => query(sql`update login_sessions set expires=clock_timestamp() where id=${mine.login}`),
    () => request('/password', 'POST', { current: password, next: randomUUID() }, web)
  ]) {
    const mine = await phone();
    const held = await code(mine);
    await end(mine);
    assert.equal((await redeem(held)).status, 401);
  }
  assert.deepEqual(await query(sql`select client from login_sessions where expires>clock_timestamp()`), [
    { client: 'web' }
  ]);
});

test('609.3 · 临时口令的登录和网页要不到码；账号删除以后，要不到也用不了', async t => {
  const { request, phone, page, as, ask, code, redeem, query } = await handing(t);
  // 只认手机的刷新令牌。网页没有，别的令牌也不行。
  assert.equal((await request('/sessions/handoff', 'POST', {}, await page())).status, 400);
  const mine = await phone();
  assert.equal((await ask({ ...mine, refresh: mine.access })).status, 401);
  assert.equal((await ask({ ...mine, refresh: 'nothing' })).status, 401);
  const held = await code(mine);
  await query(sql`update login_sessions set restricted=true where id=${mine.login}`);
  const refused = await ask(mine);
  assert.deepEqual([refused.status, await refused.json()], [403, { error: 'new_password_needed' }]);
  assert.equal((await redeem(held)).status, 403);
  await query(sql`update login_sessions set restricted=false where id=${mine.login}`);
  const last = await code(mine);
  const { revision } = await (await request('/deletions/preview', 'POST', { key: 'all' }, as(mine.access))).json();
  assert.equal((await request('/deletions', 'POST', { key: 'all', revision }, as(mine.access))).status, 201);
  assert.equal((await ask(mine)).status, 401);
  assert.equal((await redeem(last)).status, 401);
  assert.deepEqual(await query(sql`select 1 from login_sessions`), []);
});

test('609.3 · 乱试和不停地要码都会被拦下，手表登录成功就重新算', async t => {
  const { phone, ask, code, redeem } = await handing(t);
  const [mine, other] = [await phone(), await phone()];
  for (let i = 0; i < 12; i++) assert.equal((await redeem(await code(mine))).status, 200);
  for (let i = 0; i < 10; i++) await code(mine);
  assert.equal((await ask(mine)).status, 429);
  const held = await code(other);
  const junk = async () => (await redeem(randomBytes(32).toString('hex'))).status;
  for (let i = 0; i < 10; i++) assert.equal(await junk(), 401);
  assert.equal(await junk(), 429);
  // 同一个地方有人乱试，不耽误别人用真的码。
  assert.equal((await redeem(held)).status, 200);
});

// 偷令牌的人和手机主人都拿着 mine 那一对。
async function stealing(t: TestContext) {
  const lab = await handing(t);
  const reads = async (access: string) =>
    (await lab.request('/conversations', 'GET', undefined, lab.as(access))).status;
  const stop = (id: string, access: string) => lab.request(`/sessions/${id}`, 'DELETE', undefined, lab.as(access));
  const steal = async (renewed: boolean) => {
    const mine = await lab.phone();
    const stolen = renewed ? await (await lab.refresh(mine.refresh)).json() : { ...mine };
    const given = await (await lab.redeem(await lab.code(stolen))).json();
    assert.deepEqual([await reads(stolen.access), await reads(given.access)], [200, 200]);
    return { mine, stolen, given };
  };
  return { ...lab, reads, stop, steal };
}

test('609.3 · 手机的令牌被人复制，拿去换出来的登录在手机下次换令牌时一起停掉，不用等', async t => {
  const { request, as, refresh, ask, reads, stop, steal } = await stealing(t);
  for (const renewed of [false, true]) {
    const { mine, stolen, given } = await steal(renewed);
    assert.equal((await ask(given)).status, 403);
    assert.equal((await refresh(mine.refresh)).status, 401);
    assert.deepEqual([await reads(stolen.access), await reads(given.access)], [401, 401]);
  }
  // 先把手机的登录退掉，或者用换出来的登录去停它，都躲不过。
  const left = await steal(true);
  assert.equal((await request('/logout', 'POST', undefined, as(left.stolen.access))).status, 204);
  assert.equal((await refresh(left.mine.refresh)).status, 401);
  assert.equal(await reads(left.given.access), 401);
  // 手机还没换过令牌就退出，旧的那一对以后不会再出现，所以退出时就要停。
  for (const [method, path] of [
    ['POST', '/logout'],
    ['DELETE', '/sessions/']
  ] as const) {
    const { mine, given } = await steal(false);
    const way = method === 'POST' ? path : path + mine.login;
    assert.equal((await request(way, method, undefined, as(mine.access))).status, 204);
    assert.equal(await reads(given.access), 401);
  }
  const stopped = await steal(false);
  assert.equal((await stop(stopped.stolen.login, stopped.given.access)).status, 204);
  assert.equal((await refresh(stopped.mine.refresh)).status, 401);
  assert.equal(await reads(stopped.given.access), 401);
});

test('609.3 · 手机的登录到了最后一天才回来：换不到新令牌，但偷来的登录照样停掉，自己的手表留着', async t => {
  const { key, redeem, refresh, code, reads, steal, phone, query } = await stealing(t);
  // 和真的一样签，只是已经过期。
  const ended = async ({ refresh }: { refresh: string }) => {
    const { payload } = decode(refresh);
    return sign({ ...payload, exp: Math.floor(Date.now() / 1000) - 1 }, key, 'HS256');
  };
  const { mine, given } = await steal(false);
  const own = await phone();
  const watch = await (await redeem(await code(own))).json();
  for (const { login } of [mine, own])
    await query(sql`update login_sessions set expires=clock_timestamp() where id=${login}`);
  assert.equal((await refresh(await ended(mine))).status, 401);
  assert.equal((await refresh(await ended(own))).status, 401);
  assert.deepEqual([await reads(given.access), await reads(watch.access)], [401, 200]);
  // 登录还在，令牌过期了：还是换不到。别人签的一概不认。
  const other = await phone();
  assert.equal((await refresh(await ended(other))).status, 401);
  assert.equal((await refresh(await sign({ ...decode(other.refresh).payload }, 'other', 'HS256'))).status, 401);
  assert.equal(await reads(other.access), 200);
});

test('609.3 · 两边刚好同时换到同一对令牌，偷的人再去要码，一样会被发现', async t => {
  const { phone, refresh, ask, code, redeem, reads } = await stealing(t);
  const mine = await phone();
  const stolen = await (await refresh(mine.refresh)).json();
  Object.assign(mine, await (await refresh(mine.refresh)).json());
  assert.equal(mine.refresh, stolen.refresh);
  const given = await (await redeem(await code(stolen))).json();
  assert.equal((await refresh(mine.refresh)).status, 401);
  assert.equal(await reads(given.access), 401);

  // 码还没用，手机就来换令牌：两边又是同一对，这个码作废。
  const next = await phone();
  const copy = { ...next };
  const held = await code(copy);
  Object.assign(next, await (await refresh(next.refresh)).json());
  assert.equal(next.refresh, copy.refresh);
  assert.equal((await redeem(held)).status, 401);
  // 拿着前一对来要码要不到，登录也不受影响。
  const old = { ...next };
  Object.assign(next, await (await refresh(next.refresh)).json());
  assert.equal((await ask(old)).status, 409);
  assert.equal((await refresh(next.refresh)).status, 200);
});

test('609.2 · 手机太久没用、退出或者在别处被停掉，手表的登录都留着；后来发现令牌被盗，也只停盗来的', async t => {
  const { request, phone, page, as, refresh, code, redeem, query, reads } = await stealing(t);
  const letIn = async () => {
    const mine = await phone();
    const watch = await (await redeem(await code(mine))).json();
    return { mine, watch };
  };
  // 过期的登录由后台任务删掉，然后手机才回来。
  const unused = await letIn();
  await query(sql`update login_sessions set expires=clock_timestamp() where id=${unused.mine.login}`);
  assert.equal((await refresh(unused.mine.refresh)).status, 401);
  assert.equal(await reads(unused.watch.access), 200);
  const worker = connect(process.env.TEST_WORKER_URL, 1);
  await worker.execute(sql`select maintain_retention()`).finally(() => worker.$client.end());
  assert.deepEqual(await query(sql`select 1 from login_sessions where id=${unused.mine.login}`), []);
  assert.equal((await refresh(unused.mine.refresh)).status, 401);
  assert.equal(await reads(unused.watch.access), 200);

  const left = await letIn();
  assert.equal((await request('/logout', 'POST', undefined, as(left.mine.access))).status, 204);
  assert.equal((await refresh(left.mine.refresh)).status, 401);
  const elsewhere = await letIn();
  assert.equal((await request(`/sessions/${elsewhere.mine.login}`, 'DELETE', undefined, await page())).status, 204);
  assert.equal((await refresh(elsewhere.mine.refresh)).status, 401);
  assert.deepEqual([await reads(left.watch.access), await reads(elsewhere.watch.access)], [200, 200]);

  const robbed = await letIn();
  const stolen = { ...robbed.mine };
  const given = await (await redeem(await code(stolen))).json();
  assert.equal((await refresh(robbed.mine.refresh)).status, 401);
  assert.deepEqual([await reads(robbed.watch.access), await reads(given.access)], [200, 401]);
});
