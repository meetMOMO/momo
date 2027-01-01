import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';
import { sign } from 'hono/jwt';
import { asUser, sql, isLocalUser } from '@meetmomo/momo-database';
import { fixture, asTest } from './fixture.ts';
import { chatRoutes } from '../dist/chat/routes.js';
import { createEngine } from '../dist/chat/engine.js';
import { localLogin } from '../dist/chat/local-account.js';
import { openSession, Denied } from '../dist/chat/store.js';

// MOMO-US-014: expiry, password change, rate limit, duplicate registration and the absence of a recovery path.
async function local(t: TestContext) {
  const { db, provider } = await fixture(t);
  const key = randomUUID();
  const engine = createEngine(
    db,
    {
      ...provider,
      modelStatus: async () => ({ provider: 'ollama' as const, model: 'qwen3:8b', state: 'ready' as const })
    },
    isLocalUser
  );
  let now = Date.now();
  engine.clock = () => new Date(now);
  const app = chatRoutes(engine, { local: true, key, warmup: async () => {} }, () => {});
  const request = (path: string, method = 'GET', body?: unknown, cookie = '') =>
    asTest(
      app.request(path, {
        method,
        headers: { cookie, 'X-Momo': 'chat', 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body)
      })
    );
  const login = (user: string, password: string, register = false) =>
    request('/login', 'POST', { user, password, ...(register ? { register: true } : {}) });
  const session = async (user: string, password: string, register = false) => {
    const res = await login(user, password, register);
    assert.equal(res.status, 200);
    return res.headers.get('set-cookie')!.split(';')[0];
  };
  const name = () => `u${randomUUID().slice(0, 12)}`;
  const query = (user: string, statement) =>
    asUser(db, `local:${user}`, async tx => (await tx.execute(statement)).rows as any[]);
  return {
    db,
    engine,
    app,
    key,
    request,
    login,
    session,
    name,
    query,
    advance: (ms: number) => (now += ms)
  };
}

// Read an event stream until the server closes it. Returns the text received, or 'open' if it stays open.
async function drain(response: Response, ms = 20_000) {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let text = '';
  const deadline = Date.now() + ms;
  // One read at a time: a read that lost a race would otherwise swallow the next chunk.
  let pending = reader.read();
  while (Date.now() < deadline) {
    const chunk = await Promise.race([pending, new Promise<'wait'>(resolve => setTimeout(resolve, 200, 'wait'))]);
    if (chunk === 'wait') continue;
    if (chunk.done) return text;
    text += decoder.decode(chunk.value);
    pending = reader.read();
  }
  await reader.cancel();
  return 'open:' + text;
}

test('登录过期后发送被拒绝，消息未入库；重新登录后按原编号重发，只留一条', async t => {
  const { request, session, name, query, db, key } = await local(t);
  const user = name();
  const password = randomUUID();
  const first0 = await session(user, password, true);
  const { id } = await (await request('/conversations', 'POST', {}, first0)).json();
  const client = randomUUID();
  const turn = (cookieValue: string) =>
    request(`/conversations/${id}/turns`, 'POST', { input: '今天有点累', client_message_id: client }, cookieValue);
  const turns = async () => (await query(user, sql`select 1 from turns`)).length;

  // 登录行已过期，Cookie 本身还在：账号、会话列表、发送都读不到，也写不进去。
  // 接口角色不能改登录行，所以直接用一条已过期的登录行配上仍在有效期内的令牌。
  const lapsed = randomUUID();
  await openSession(db, `local:${user}`, lapsed, new Date(Date.now() - 1000), 'unknown');
  const lapsedToken = await sign(
    { iss: 'momo-local', aud: 'momo-api', sub: `local:${user}`, jti: lapsed, exp: Math.floor(Date.now() / 1000) + 600 },
    key,
    'HS256'
  );
  const lapsedCookie = `momo_local_session=${lapsedToken}`;
  for (const [path, method, body] of [
    [`/conversations/${id}/turns`, 'POST', { input: '今天有点累', client_message_id: client }],
    ['/conversations', 'GET'],
    [`/conversations/${id}/turns?after=0`, 'GET']
  ] as const) {
    const refused = await request(path, method, body, lapsedCookie);
    assert.equal(refused.status, 401);
    assert.deepEqual(await refused.json(), { error: 'unavailable' });
  }
  assert.equal(await turns(), 0);

  // 令牌本身过期（浏览器按 maxAge 删除 Cookie 前的最后一刻）同样被拒绝。
  // 登录行仍有效、令牌已过期：同一个 jti 重新签一个过期令牌。
  const claims = { iss: 'momo-local', aud: 'momo-api' };
  const live = JSON.parse(Buffer.from(first0.split('=')[1].split('.')[1], 'base64url').toString());
  assert.equal((await request('/conversations', 'GET', undefined, first0)).status, 200);
  const stale = await sign(
    { ...claims, sub: `local:${user}`, jti: live.jti, exp: Math.floor(Date.now() / 1000) - 5 },
    key,
    'HS256'
  );
  assert.equal((await turn(`momo_local_session=${stale}`)).status, 401);

  // 重新登录后同一会话仍在；用草稿里保存的同一个编号重发，再重发一次也只有一条。
  const again = await session(user, password);
  assert.equal((await (await request('/conversations', 'GET', undefined, again)).json()).conversations[0].id, id);
  const first = await turn(again);
  assert.equal(first.status, 202);
  const second = await turn(again);
  assert.equal(second.status, 202);
  assert.equal(await turns(), 1);
  assert.equal(
    (
      await asUser(
        db,
        `local:${user}`,
        async tx =>
          (await tx.execute(sql`select count(*)::int as n from turns where client_message_id=${client}`)).rows[0] as any
      )
    ).n,
    1
  );
});

test('修改口令使其他登录立即失效、订阅中断，旧口令不能再用；登出的窗口读不到内容', async t => {
  const { request, session, login, name, query, db, app } = await local(t);
  const user = name();
  const oldPassword = randomUUID();
  const newPassword = randomUUID();
  const other = name();
  const bystander = await session(other, randomUUID(), true);
  const a = await session(user, oldPassword, true);
  const b = await session(user, oldPassword);
  const c = await session(user, oldPassword);
  const { id } = await (await request('/conversations', 'POST', {}, a)).json();
  assert.equal((await request('/conversations', 'GET', undefined, b)).status, 200);

  // 窗口 B 正在订阅这个会话。
  const stream = await app.request(`/conversations/${id}/events`, { headers: { cookie: b, 'X-Momo': 'chat' } });
  assert.equal(stream.status, 200);
  const closed = drain(stream);

  // 没登录、口令写错、新口令太弱或和旧口令相同，都不会改动任何东西。
  const change = (body: unknown, cookie = a) => request('/password', 'POST', body, cookie);
  assert.equal((await change({ current: oldPassword, next: newPassword }, '')).status, 401);
  assert.equal((await change({ current: randomUUID(), next: newPassword })).status, 403);
  assert.equal((await change({ current: oldPassword, next: 'short' })).status, 400);
  assert.equal((await change({ current: oldPassword, next: oldPassword })).status, 400);
  assert.equal((await change({ current: oldPassword, next: newPassword, extra: 1 })).status, 400);
  assert.equal((await login(user, oldPassword)).status, 200);
  assert.equal((await request('/conversations', 'GET', undefined, b)).status, 200);

  assert.equal((await change({ current: oldPassword, next: newPassword })).status, 204);

  // 其他两个窗口立即读不到，订阅随之关闭；发起修改的窗口和别的账号不受影响。
  for (const stale of [b, c]) {
    assert.equal((await request('/conversations', 'GET', undefined, stale)).status, 401);
    assert.equal((await request(`/conversations/${id}/turns?after=0`, 'GET', undefined, stale)).status, 401);
  }
  const received = await closed;
  assert.ok(!received.startsWith('open:'), '订阅应在口令修改后关闭');
  assert.match(received, /event: unavailable/);
  assert.equal((await request('/conversations', 'GET', undefined, a)).status, 200);
  assert.equal((await request('/conversations', 'GET', undefined, bystander)).status, 200);
  // 旧口令不能再登录，新口令可以；原有会话仍属于这个账号。
  assert.equal((await login(user, oldPassword)).status, 401);
  const fresh = await session(user, newPassword);
  assert.equal((await (await request('/conversations', 'GET', undefined, fresh)).json()).conversations[0].id, id);
  assert.equal((await query(user, sql`select version from local_credentials`))[0].version, 1);
  // 数据库里只剩发起修改的窗口、刚登录的窗口。
  assert.equal((await query(user, sql`select count(*)::int as n from login_sessions`))[0].n, 2);

  // 在修改前已核对旧口令的登录，不能在修改之后再开出会话。
  const verified = await localLogin(db, { user, password: newPassword });
  assert.equal((await change({ current: newPassword, next: oldPassword })).status, 204);
  await assert.rejects(
    openSession(
      db,
      `local:${user}`,
      randomUUID(),
      new Date(Date.now() + 60_000),
      'unknown',
      undefined,
      verified.credential
    ),
    (error: unknown) => error instanceof Denied && error.status === 401
  );

  // 登出：只结束这个窗口，它读不到内容，订阅中断；其他窗口不受影响。（上一步又改回了旧口令）
  const closing = await session(user, oldPassword);
  const keep = await session(user, oldPassword);
  const watching = await app.request(`/conversations/${id}/events`, { headers: { cookie: closing, 'X-Momo': 'chat' } });
  assert.equal(watching.status, 200);
  const ended = drain(watching);
  assert.equal((await request('/logout', 'POST', {}, closing)).status, 204);
  assert.equal((await request('/conversations', 'GET', undefined, closing)).status, 401);
  assert.equal((await request(`/conversations/${id}/turns?after=0`, 'GET', undefined, closing)).status, 401);
  assert.match(await ended, /event: unavailable/);
  assert.equal((await request('/conversations', 'GET', undefined, keep)).status, 200);
  assert.equal((await request('/conversations', 'GET', undefined, a)).status, 200);
});

test('509 · 改口令其实成了，只是答复丢了：同样的内容再来一次也成；换一个新口令要用现在的口令，猜不出来照样拒绝', async t => {
  const { request, session, login, name, query } = await local(t);
  const user = name();
  const [first, second, third] = [randomUUID(), randomUUID(), randomUUID()];
  const a = await session(user, first, true);
  const change = async (current: string, next: string) =>
    (await request('/password', 'POST', { current, next }, a)).status;
  assert.equal(await change(first, second), 204);
  const b = await session(user, second);
  // Again, as if nobody had heard of it. The other logins end again as well, which is what the page says.
  assert.equal(await change(first, second), 204);
  assert.equal((await request('/conversations', 'GET', undefined, b)).status, 401);
  assert.equal((await request('/conversations', 'GET', undefined, a)).status, 200);
  assert.equal((await login(user, second)).status, 200);
  // The one from before opens nothing any more, neither alone nor for another one.
  assert.equal(await change(first, third), 403);
  assert.equal(await change(randomUUID(), randomUUID()), 403);
  assert.equal((await login(user, first)).status, 401);
  assert.equal(await change(second, third), 204);
  assert.equal((await login(user, third)).status, 200);
  assert.equal((await query(user, sql`select version from local_credentials`))[0].version, 3);
});

test('口令修改与登录同时发生：账号锁保证修改后不会再有旧口令开出的会话', async t => {
  const { request, session, login, name, query } = await local(t);
  const user = name();
  const oldPassword = randomUUID();
  const newPassword = randomUUID();
  const a = await session(user, oldPassword, true);
  // 多轮并发：每一轮里登录和修改同时发出，最后旧口令开出的会话只能在修改前出现，修改后全部被删除。
  const results = await Promise.all([
    request('/password', 'POST', { current: oldPassword, next: newPassword }, a),
    ...Array.from({ length: 6 }, () => login(user, oldPassword))
  ]);
  assert.equal(results[0].status, 204);
  for (const res of results.slice(1)) assert.ok([200, 401].includes(res.status), String(res.status));
  // 修改提交之后，只剩发起修改的窗口，以及在修改之后用新口令登录的窗口（这里没有）。
  const cookies = results
    .slice(1)
    .filter(res => res.status === 200)
    .map(res => res.headers.get('set-cookie')!.split(';')[0]);
  const alive = [];
  for (const cookie of cookies) alive.push((await request('/conversations', 'GET', undefined, cookie)).status);
  // 登录若排在修改之后，会因版本不符被拒绝；排在之前的会话已被删除。所以不会有仍然有效的旧口令会话。
  assert.deepEqual(
    alive.filter(status => status === 200),
    []
  );
  assert.equal((await query(user, sql`select count(*)::int as n from login_sessions`))[0].n, 1);
});

test('账号名连续输错口令后限速，提示不透露账号是否存在，其他账号和窗口口令修改共用同一份次数', async t => {
  const { request, login, session, name, advance } = await local(t);
  const user = name();
  const password = randomUUID();
  const ghost = name();
  await session(user, password, true);
  const neighbour = name();
  const neighbourPassword = randomUUID();
  await session(neighbour, neighbourPassword, true);

  const attempt = async (who: string) => {
    const res = await login(who, randomUUID());
    return { status: res.status, body: await res.json() };
  };
  // 已有账号和不存在的账号，失败时的状态码、响应体和被限速的时点完全一致。
  const real: number[] = [];
  const unknown: number[] = [];
  let realBody, unknownBody;
  for (let i = 0; i < 11; i++) {
    const a = await attempt(user);
    const b = await attempt(ghost);
    real.push(a.status);
    unknown.push(b.status);
    if (i === 0) [realBody, unknownBody] = [a.body, b.body];
    if (a.status === 429) assert.deepEqual(a.body, b.body);
  }
  assert.deepEqual(real, unknown);
  assert.deepEqual(real, [...Array(10).fill(401), 429]);
  assert.deepEqual(realBody, unknownBody);
  assert.deepEqual(realBody, { error: 'unavailable' });

  // 限速期间正确口令也不放行；窗口过后恢复，成功后计数清零。
  assert.equal((await login(user, password)).status, 429);
  assert.equal((await login(user, randomUUID(), true)).status, 429);
  assert.equal((await login(ghost, randomUUID(), true)).status, 429);
  // 其他账号不受影响。
  assert.equal((await login(neighbour, neighbourPassword)).status, 200);
  advance(15 * 60_000 + 1000);
  const ok = await login(user, password);
  assert.equal(ok.status, 200);
  for (let i = 0; i < 9; i++) assert.equal((await login(user, randomUUID())).status, 401);
  assert.equal((await login(user, password)).status, 200);
  for (let i = 0; i < 9; i++) assert.equal((await login(user, randomUUID())).status, 401);

  // 改口令时输错当前口令和登录输错共用一份次数，已登录的窗口也不能借此无限猜。
  const cookie = ok.headers.get('set-cookie')!.split(';')[0];
  assert.equal((await request('/password', 'POST', { current: randomUUID(), next: randomUUID() }, cookie)).status, 403);
  assert.equal((await request('/password', 'POST', { current: randomUUID(), next: randomUUID() }, cookie)).status, 429);
  assert.equal((await login(user, password)).status, 429);
});

test('账号名已被占用时再注册：不覆盖、不合并、不发会话，原账号的内容读不到', async t => {
  const { request, login, session, name, query } = await local(t);
  const user = name();
  const password = randomUUID();
  const cookie = await session(user, password, true);
  const { id } = await (await request('/conversations', 'POST', {}, cookie)).json();
  const before = await query(user, sql`select salt,verifier,version from local_credentials`);
  const accountBefore = await query(user, sql`select user_id,timezone,data_version,deleted_at from accounts`);

  const intruder = randomUUID();
  for (const typed of [user, user.toUpperCase(), `  ${user}  `]) {
    const res = await request('/login', 'POST', {
      user: typed,
      password: intruder,
      register: true,
      timezone: 'Asia/Tokyo'
    });
    assert.equal(res.status, 409);
    assert.equal(res.headers.get('set-cookie'), null);
  }
  assert.deepEqual(await query(user, sql`select salt,verifier,version from local_credentials`), before);
  assert.deepEqual(
    await query(user, sql`select user_id,timezone,data_version,deleted_at from accounts`),
    accountBefore
  );
  assert.equal((await query(user, sql`select count(*)::int as n from login_sessions`))[0].n, 1);
  assert.equal((await query(user, sql`select count(*)::int as n from conversations`))[0].n, 1);
  // 用新口令登不进去，原口令仍可用，会话归原账号。
  assert.equal((await login(user, intruder)).status, 401);
  const owner = await session(user, password);
  assert.equal((await (await request('/conversations', 'GET', undefined, owner)).json()).conversations[0].id, id);

  // 账号整体删除后，名字仍被占用：不能重新注册出一个同名空账号来冒充，也登不进去。
  const { revision } = await (await request('/deletions/preview', 'POST', { key: 'all' }, owner)).json();
  assert.equal((await request('/deletions', 'POST', { key: 'all', revision }, owner)).status, 201);
  assert.equal((await login(user, password, true)).status, 409);
  assert.equal((await login(user, password)).status, 401);
});

test('没有任何不经身份验证就能读取或重置账号的入口', async t => {
  const { app, request, session, name } = await local(t);
  const cookie = await session(name(), randomUUID(), true);
  const { id } = await (await request('/conversations', 'POST', {}, cookie)).json();
  // 未登录即可访问的入口是固定清单：登录、用更换令牌换新的一对、凭一次性回执查删除进度（只返回进度）、
  // 模型状态和谁能看到聊天的说明（都不含用户数据）、凭自己保管的恢复码设新口令（MOMO-US-509）、
  // 用手机的更换令牌要一个一次性的码，再用这个码让手表登录（MOMO-US-609）。
  const open = new Set([
    'POST /login',
    'POST /login/refresh',
    'POST /login/handoff',
    'POST /sessions/handoff',
    'POST /deletions/:id/status',
    'GET /model',
    'GET /notice',
    'POST /recover'
  ]);
  const params: Record<string, string> = { id, reply: id, client: id };
  const seen = new Set<string>();
  for (const route of app.routes) {
    if (route.method === 'ALL') continue;
    const label = `${route.method} ${route.path}`;
    seen.add(label);
    if (open.has(label)) continue;
    if (label !== 'POST /recovery-code')
      assert.doesNotMatch(route.path, /forgot|recover|reset-password|reset_password|password-reset/i);
    const path = route.path.replace(/:(\w+)/g, (_, key) => params[key] ?? id);
    const res = await request(path, route.method, route.method === 'GET' ? undefined : {});
    assert.equal(res.status, 401, label);
  }
  for (const label of open) assert.ok(seen.has(label), label);
  assert.ok(seen.has('POST /password'));
  // 没有正确的恢复码，设不了新口令，也得不到恢复码。
  const guess = await request('/recover', 'POST', {
    user: 'nobody-here',
    code: 'AAAA-AAAA-AAAA-AAAA',
    next: 'another-password'
  });
  assert.equal(guess.status, 401);
  assert.equal((await guess.json()).code, undefined);
  // 换令牌只认签过名的更换令牌：网页登录用的那串也换不到。
  const kept = cookie.split('=')[1];
  for (const refresh of ['x', kept]) assert.equal((await request('/login/refresh', 'POST', { refresh })).status, 401);
  // 回执接口不返回会话或记忆，也不发会话：凭据不对时与账号不存在的结果相同。
  const probe = await request(`/deletions/${randomUUID()}/status`, 'POST', {
    user: 'local:nobody',
    proof: randomUUID()
  });
  assert.equal(probe.status, 404);
  assert.equal(probe.headers.get('set-cookie'), null);
});

// Every request of a burst arrives before the first password has been compared.
test('401.2 · 同时发出的猜测共用一份次数：只核对 10 次，其余被拒绝，猜对的那次排在后面也进不去', async t => {
  const { login, session, request, name } = await local(t);
  const user = name();
  const password = randomUUID();
  const cookie = await session(user, password, true);
  const burst = (last: string) =>
    Promise.all([...Array.from({ length: 29 }, () => randomUUID()), last].map(guess => login(user, guess)));
  const statuses = (await burst(password)).map(res => res.status);
  assert.deepEqual(statuses, [...Array(10).fill(401), ...Array(20).fill(429)]);

  const other = name();
  const mine = await session(other, password, true);
  const changes = await Promise.all(
    Array.from({ length: 30 }, () =>
      request('/password', 'POST', { current: randomUUID(), next: randomUUID() }, mine).then(res => res.status)
    )
  );
  // Each request reads its session first, so which ten come first is not fixed. That there are ten is.
  assert.deepEqual(changes.sort(), [...Array(10).fill(403), ...Array(20).fill(429)]);
  // The logins already open are not affected.
  for (const open of [cookie, mine])
    assert.equal((await request('/conversations', 'GET', undefined, open)).status, 200);
});

test('401.2 · 过大的请求在核对账号之前就被拒绝，不占猜测次数，录音接口不受这个上限影响', async t => {
  const { app, login, name, request, session } = await local(t);
  const user = name();
  const password = randomUUID();
  const cookie = await session(user, password, true);
  const huge = JSON.stringify({ user, password: 'x'.repeat(70_000) });
  const post = (body: string | ReadableStream, headers = {}) =>
    app.request('/login', { method: 'POST', headers: { 'X-Momo': 'chat', ...headers }, body, duplex: 'half' } as any);
  for (let i = 0; i < 12; i++) assert.equal((await post(huge, { 'Content-Length': String(huge.length) })).status, 413);
  // Without a declared length the body is counted as it arrives.
  assert.equal((await post(new Blob([huge]).stream())).status, 413);
  assert.equal((await login(user, password)).status, 200);
  const recording = await app.request('/transcribe', {
    method: 'POST',
    headers: { cookie, 'X-Momo': 'chat', 'Content-Type': 'application/octet-stream' },
    body: new Uint8Array(100_000)
  });
  assert.equal(recording.status, 404);
  const { id } = await (await request('/conversations', 'POST', {}, cookie)).json();
  const longest = await request(
    `/conversations/${id}/turns`,
    'POST',
    { input: '长'.repeat(2000), client_message_id: randomUUID() },
    cookie
  );
  assert.equal(longest.status, 202);
});

test('014.4、404.9 · 一个来源换着账号名试，登录和恢复码合起来 60 次后被拒绝；成功的和格式不对的不算，别的来源不受影响', async t => {
  const { db, engine, key, name, advance } = await local(t);
  const server = chatRoutes(engine, { local: true, key, server: { idleMs: 3_600_000, maxMs: 3_600_000 } }, () => {});
  const post = async (path: string, body: object, source = '203.0.113.1') =>
    (
      await server.request(path, {
        method: 'POST',
        headers: { 'X-Momo': 'chat', 'Content-Type': 'application/json', 'X-Forwarded-For': source },
        body: JSON.stringify(body)
      })
    ).status;
  const user = name();
  const password = randomUUID();
  await localLogin(db, { user, password, register: true });
  const right = (source?: string) => post('/login', { user, password }, source);
  const wrong = (source?: string) => post('/login', { user: name(), password: randomUUID() }, source);
  const wrongCode = () => post('/recover', { user: name(), code: 'AAAA-AAAA-AAAA-AAAA-AAAA', next: randomUUID() });
  // Every name is tried once, so none of them reaches a limit of its own.
  for (let i = 0; i < 59; i++) assert.equal(await (i % 2 ? wrongCode() : wrong()), 401);
  for (let i = 0; i < 3; i++) assert.equal(await right(), 200);
  for (let i = 0; i < 3; i++) assert.equal(await post('/login', { user: name() }), 400);
  assert.equal(await wrong(), 401);
  assert.deepEqual([await wrong(), await wrongCode(), await right()], [429, 429, 429]);
  assert.deepEqual([await right('203.0.113.2'), await wrong('203.0.113.2')], [200, 401]);
  advance(15 * 60_000 + 1000);
  assert.equal(await right(), 200);
});

test('014.4 · 开发机分不清来源，别人换着账号名输错再多次，也不影响没输错的账号', async t => {
  const { login, session, name } = await local(t);
  const user = name();
  const password = randomUUID();
  await session(user, password, true);
  const wrong = await Promise.all(Array.from({ length: 61 }, () => login(name(), randomUUID())));
  assert.deepEqual([...new Set(wrong.map(({ status }) => status))], [401]);
  assert.equal((await login(user, password)).status, 200);
});
