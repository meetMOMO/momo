import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';
import { asUser, isLocalUser, sql } from '@meetmomo/momo-database';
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
  return { db, key, name, password, user, request, query, phone, page, as, refresh };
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
