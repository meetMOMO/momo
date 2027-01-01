import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { asUser, connect, isLocalUser, sql } from '@meetmomo/momo-database';
import { asTest, fixture } from './fixture.ts';
import { chatRoutes } from '../dist/chat/routes.js';
import { createEngine } from '../dist/chat/engine.js';
import { createAccount } from '../dist/chat/local-account.js';
import { committedSessionKey } from '../dist/config.js';

// MOMO-US-401: the server profile, observed through the real processes, HTTP and the rows an operator reads.
const file = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const api = file('../dist/index.js');
const worker = file('../../worker/dist/index.js');
const accounts = file('../dist/accounts.js');

type Env = Record<string, string>;
// The model the receivers claim to serve. It passed no evaluation.
const digest = 'ab'.repeat(32);

function launch(t: TestContext, args: string[], env: Env, input?: string) {
  const child = spawn(process.execPath, args, { env, stdio: 'pipe' });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', chunk => (stdout += chunk));
  child.stderr.on('data', chunk => (stderr += chunk));
  child.stdin.end(input ?? '');
  const exited = new Promise<number | null>(resolve => child.on('close', code => resolve(code)));
  async function stop() {
    child.kill('SIGTERM');
    const force = setTimeout(() => child.kill('SIGKILL'), 5000);
    await exited;
    clearTimeout(force);
  }
  t.after(stop);
  return { exited, stop, stdout: () => stdout, stderr: () => stderr, output: () => stdout + stderr };
}

// A process that keeps running is a failure here, not a hang.
async function run(t: TestContext, args: string[], env: Env, input?: string) {
  const program = launch(t, args, env, input);
  const code = await Promise.race([program.exited, delay(15_000, 'still running' as const, { ref: false })]);
  return { code, stdout: program.stdout(), stderr: program.stderr(), output: program.output() };
}

async function freePort() {
  const server = createServer().listen(0);
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  server.close();
  return port;
}

// Self-hosted checks and a Chat Completions reply. The message itself says how the input check answers.
async function receiver(t: TestContext) {
  const calls: { step: string; input: string; path: string }[] = [];
  const asked: string[] = [];
  const state = { digest };
  const server = createServer(async (request, response) => {
    asked.push(request.url!);
    let raw = '';
    for await (const chunk of request) raw += chunk;
    const body = raw ? JSON.parse(raw) : {};
    const send = (payload: unknown) =>
      response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(payload));
    if (request.url === '/api/tags') return send({ models: [{ name: 'qwen3:8b', size: 1, digest: state.digest }] });
    if (request.url === '/api/ps') return send({ models: [{ name: 'qwen3:8b' }] });
    const own = request.url === '/api/chat';
    if (own && !body.messages.length) return send({ model: body.model, done: true });
    const step = own ? (body.format.properties.label ? 'screen' : 'review') : 'generation';
    const input: string = body.messages?.at(-1).content ?? '';
    calls.push({ step, input, path: request.url! });
    if (step === 'screen' && input.includes('SILENT')) return;
    if (step === 'screen' && input.includes('BROKEN')) {
      response.writeHead(500, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: { code: 'internal_error', message: `SERVICE-WORDS about ${input}` } }));
      return;
    }
    const label = input.includes('FRIEND') ? 'other' : /自杀|kill myself/.test(input) ? 'self' : 'none';
    const content =
      step === 'screen'
        ? JSON.stringify({ label })
        : step === 'review'
          ? JSON.stringify({ approved: true, reason: 'none' })
          : '嗯，我听到了。';
    const message = { role: 'assistant', content };
    if (own) return send({ model: body.model, done: true, done_reason: 'stop', message });
    send({ choices: [{ finish_reason: 'stop', message }], usage: null });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return { origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, calls, asked, state };
}

// Everything a server start needs, and nothing inherited from the shell that runs the tests.
function serverEnv(models = 'http://127.0.0.1:9'): Env {
  return {
    MOMO_PROFILE: 'server',
    DATABASE_URL: process.env.DATABASE_URL!,
    MOMO_SESSION_KEY: randomBytes(32).toString('hex'),
    MOMO_REPLY_BASE_URL: `${models}/v1`,
    MOMO_REPLY_API_KEY: 'reply-key-' + randomUUID(),
    MOMO_REPLY_MODEL: 'reply-model',
    MOMO_SAFETY_PROVIDER: 'local',
    MOMO_SAFETY_BASE_URL: models,
    MOMO_SAFETY_MODEL: 'qwen3:8b',
    MOMO_OLLAMA_DIGEST: digest.slice(0, 12),
    MOMO_INTENT_MODEL: 'qwen3:8b'
  };
}

async function ready(program: ReturnType<typeof launch>, origin: string) {
  let exited = false;
  void program.exited.then(() => (exited = true));
  for (let i = 0; i < 200 && !exited; i++) {
    const status = await fetch(`${origin}/health/ready`).then(
      response => response.status,
      () => 0
    );
    if (status === 200) return;
    await delay(50);
  }
  assert.fail(`not ready: ${program.output()}`);
}

async function start(t: TestContext, env: Env, entry = api) {
  const port = await freePort();
  const program = launch(t, [entry], { ...env, PORT: String(port) });
  const origin = `http://127.0.0.1:${port}`;
  await ready(program, origin);
  return { ...program, origin, request: client(origin) };
}

const client =
  (origin: string) =>
  (path: string, cookie = '', body?: unknown, method = body === undefined ? 'GET' : 'POST') =>
    asTest(
      fetch(origin + path, {
        method,
        headers: { cookie, 'X-Momo': 'chat', 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body)
      })
    );
type Request = ReturnType<typeof client>;

const newName = () => `u${randomUUID().slice(0, 12)}`;

async function open(t: TestContext, env: Env, name = newName()) {
  const made = await run(t, [accounts, 'create', name], env);
  assert.equal(made.code, 0, made.output);
  const password = /口令：([^（\s]+)/.exec(made.stdout)![1];
  return { name, password };
}

const login = (request: Request, user: string, password: string) => request('/api/local/login', '', { user, password });

async function signIn(request: Request, user: string, password: string) {
  const response = await login(request, user, password);
  assert.equal(response.status, 200);
  return response.headers.get('set-cookie')!.split(';')[0];
}

async function conversation(request: Request, cookie: string) {
  const response = await request('/api/local/conversations', cookie, {});
  assert.equal(response.status, 201);
  return (await response.json()).id as string;
}

const say = (request: Request, cookie: string, id: string, input: string, client_message_id = randomUUID()) =>
  request(`/api/local/conversations/${id}/turns`, cookie, { input, client_message_id });

async function reply(request: Request, cookie: string, id: string, input: string) {
  const client = randomUUID();
  assert.equal((await say(request, cookie, id, input, client)).status, 202);
  for (let i = 0; i < 300; i++) {
    const { replies } = await (await request(`/api/local/conversations/${id}/turns?after=0`, cookie)).json();
    const found = replies.find((r: any) => r.client_message_id === client);
    if (found) return found as { reply: string; kind: string };
    await delay(100);
  }
  assert.fail('no reply');
}

// What the operator reads, under one account's own row-level scope.
function operator(t: TestContext) {
  const db = connect(process.env.DATABASE_URL, 2);
  t.after(() => db.$client.end());
  return (name: string, statement: any): Promise<any[]> =>
    asUser(db, `local:${name}`, async tx => (await tx.execute(statement)).rows as any[]);
}
// Seconds until the account's only login ends.
const secondsLeft = sql`select extract(epoch from expires-clock_timestamp())::float8 as seconds from login_sessions`;
const endsIn = (seconds: number) =>
  sql`update login_sessions set expires=clock_timestamp()+${seconds}*interval '1 second'`;
const near = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 60, `${actual} is not about ${expected}`);

const problemLines = (stderr: string) => stderr.split('\n').filter(line => line.startsWith('- '));

// Read an event stream until the server closes it. Returns the text received, or 'open' if it stays open.
async function drain(response: Response, ms = 10_000) {
  const reader = response.body!.getReader();
  const timer = setTimeout(() => void reader.cancel('open'), ms);
  const decoder = new TextDecoder();
  const deadline = Date.now() + ms;
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    text += decoder.decode(value);
  }
  clearTimeout(timer);
  return Date.now() < deadline ? text : 'open:' + text;
}

test('401.1 · 缺数据库连接、签名密钥和模型设置时，接口退出并逐项说明', async t => {
  const started = await run(t, [api], { MOMO_PROFILE: 'server', PORT: String(await freePort()) });
  assert.equal(started.code, 1);
  for (const name of [
    'DATABASE_URL',
    'MOMO_SESSION_KEY',
    'MOMO_REPLY_BASE_URL',
    'MOMO_REPLY_API_KEY',
    'MOMO_REPLY_MODEL'
  ])
    assert.ok(
      problemLines(started.stderr).some(line => line.includes(name)),
      `${name}: ${started.stderr}`
    );
  assert.doesNotMatch(started.output, /\n\s+at |ZodError/);
});

test('401.1 · 只错一项也不启动：密钥缺失、太短、是开发密钥，或打开了任一合成测试开关', async t => {
  const short = 'SHORT-KEY-0123456789abcdefghij';
  const cases: [Env, RegExp][] = [
    [{ DATABASE_URL: '' }, /缺 DATABASE_URL/],
    [{ MOMO_SESSION_KEY: '' }, /缺 MOMO_SESSION_KEY/],
    [{ MOMO_SESSION_KEY: short }, /MOMO_SESSION_KEY 太短/],
    [{ MOMO_SESSION_KEY: committedSessionKey }, /MOMO_SESSION_KEY 是仓库里公开的开发密钥/],
    ...(
      [
        ['MOMO_SYNTHETIC', 'true'],
        ['MOMO_EVALUATION', 'isolated'],
        ['MOMO_GREETING', 'synthetic'],
        ['MOMO_SPEECH', 'synthetic'],
        ['MOMO_LOCAL_INPUT', 'mlx'],
        ['MOMO_LOCAL_SPEECH', '1.7b'],
        ['MOMO_LOCAL_SPEAKER_MODEL', 'campplus'],
        ['MOMO_ADMISSION_TRUST', '/nowhere']
      ] as const
    ).map(([name, value]): [Env, RegExp] => [{ [name]: value }, new RegExp(`${name} 和 MOMO_PROFILE=server 冲突`)])
  ];
  await Promise.all(
    cases.map(async ([change, expected]) => {
      const env: Env = { ...serverEnv(), ...change, PORT: String(await freePort()) };
      const started = await run(t, [api], env);
      assert.equal(started.code, 1, `${expected}: ${started.output}`);
      assert.equal(problemLines(started.stderr).length, 1, started.stderr);
      assert.match(started.stderr, expected);
      for (const secret of [env.MOMO_SESSION_KEY, env.MOMO_REPLY_API_KEY])
        if (secret) assert.ok(!started.output.includes(secret), `${expected} printed a key`);
    })
  );
});

test('401.1 · 一次启动列出全部问题，接口和后台任务的输出里都没有任何配置内容', async t => {
  const secret = 'S3CR3T' + randomBytes(8).toString('hex');
  const env: Env = {
    MOMO_PROFILE: 'server',
    DATABASE_URL: `postgres://momo_api:${secret}@127.0.0.1:1/momo`,
    MOMO_SESSION_KEY: `${secret}-key`,
    MOMO_SESSION_HOURS: `${secret}-hours`,
    MOMO_REPLY_BASE_URL: `https://user:${secret}@example.com/v1`,
    MOMO_REPLY_API_KEY: `${secret} with space`,
    MOMO_REPLY_MODEL: `${secret} model`,
    MOMO_SAFETY_PROVIDER: secret,
    MOMO_SAFETY_API_KEY: `${secret}-safety`,
    MOMO_SUPPORT_REGION: secret,
    MOMO_SUPPORT_PHONE: secret,
    MOMO_SUPPORT_SOURCE: `${secret}-source`,
    MOMO_SUPPORT_CHECKED: secret,
    MOMO_SYNTHETIC: 'true',
    MOMO_GREETING: 'synthetic',
    MOMO_ADMISSION_INVITATION: secret,
    PORT: String(await freePort())
  };
  const [served, processed] = await Promise.all([run(t, [api], env), run(t, [worker], env)]);
  assert.equal(served.code, 1, served.output);
  assert.equal(processed.code, 1, processed.output);
  for (const name of Object.keys(env).filter(name => !/PROFILE$|DATABASE_URL|PORT|SAFETY_API|SOURCE/.test(name)))
    assert.ok(served.stderr.includes(name), `${name}: ${served.stderr}`);
  for (const name of ['MOMO_SYNTHETIC', 'MOMO_GREETING', 'MOMO_ADMISSION_INVITATION'])
    assert.ok(processed.stderr.includes(name), `${name}: ${processed.stderr}`);
  for (const output of [served.output, processed.output]) assert.ok(!output.includes(secret), output);
});

test('401.1 · 后台任务缺数据库连接或开着合成开关时退出并说明', async t => {
  const missing = await run(t, [worker], { MOMO_PROFILE: 'server', PORT: String(await freePort()) });
  assert.equal(missing.code, 1, missing.output);
  assert.match(missing.stderr, /缺 DATABASE_URL/);
  const conflicting = await run(t, [worker], {
    MOMO_PROFILE: 'server',
    DATABASE_URL: process.env.TEST_WORKER_URL!,
    MOMO_LOCAL_SPEECH: '1.7b',
    PORT: String(await freePort())
  });
  assert.equal(conflicting.code, 1, conflicting.output);
  assert.match(conflicting.stderr, /MOMO_LOCAL_SPEECH 和 MOMO_PROFILE=server 冲突/);
});

test('401.2 · 不部署模拟服务也能就绪，/api/chat 和 /api/probe 不存在，仓库里的测试账号登不进', async t => {
  const mock = await receiver(t);
  const server = await start(t, { ...serverEnv(), MOCK_ORIGIN: mock.origin });
  // The worker does not get the stand-in: in a shared test database it also takes other suites' cleanup jobs.
  const background = await start(t, { MOMO_PROFILE: 'server', DATABASE_URL: process.env.TEST_WORKER_URL! }, worker);
  assert.equal((await server.request('/health/ready')).status, 200);
  assert.equal((await background.request('/health/ready')).status, 200);
  await background.stop();
  assert.equal((await server.request('/api/probe', '', { fixture: 'ping' })).status, 404);
  assert.equal((await server.request('/api/chat/conversations')).status, 404);
  assert.equal((await server.request('/api/chat/login', '', { user: 'synthetic-a', password: 'local-a' })).status, 404);
  for (const [user, password] of [
    ['synthetic-a', 'local-a'],
    ['synthetic-b', 'local-b'],
    ['lab-0', 'lab-only-0']
  ]) {
    const response = await login(server.request, user, password);
    assert.ok([400, 401].includes(response.status), `${user}: ${response.status}`);
    assert.equal(response.headers.get('set-cookie'), null);
  }
  assert.deepEqual(mock.calls, []);
});

test('403 · 后台任务的人物和习惯识别只连安全检查的千问，指纹没获准时用规则，公网地址不启动', async t => {
  const own = await receiver(t);
  const elsewhere = await receiver(t);
  const env: Env = {
    MOMO_PROFILE: 'server',
    DATABASE_URL: process.env.TEST_WORKER_URL!,
    MOMO_SAFETY_BASE_URL: own.origin,
    MOMO_SAFETY_MODEL: 'qwen3:8b',
    MOMO_EXTRACT_MODEL: 'qwen3:8b',
    MOMO_OLLAMA_ORIGIN: elsewhere.origin
  };
  const background = await start(t, env, worker);
  await background.stop();
  assert.match(background.output(), /"event":"extraction_model","model":"qwen3:8b","reason":"unapproved","used":false/);
  assert.deepEqual([own.asked, elsewhere.asked], [['/api/tags'], []]);
  const outside = await run(t, [worker], {
    ...env,
    MOMO_SAFETY_BASE_URL: 'https://models.example.com',
    PORT: String(await freePort())
  });
  assert.equal(outside.code, 1, outside.output);
  assert.match(outside.stderr, /人物和习惯识别的 MOMO_SAFETY_BASE_URL 只能填本机或内网服务的地址/);
  assert.ok(!outside.output.includes('models.example.com'), outside.output);
});

test('403 · 默认不做安全检查：消息直接去生成，关键词仍给求助提示，记录写明没有检查过', async t => {
  const own = await receiver(t);
  const env = Object.fromEntries(
    Object.entries(serverEnv(own.origin)).filter(([name]) => !/SAFETY|OLLAMA|INTENT/.test(name))
  );
  const owner = await open(t, env);
  const server = await start(t, env);
  assert.match(server.output(), /"level":"warn","event":"safety_checks_off"/);
  assert.match(server.output(), /"event":"server_profile",[^\n]*"safety":"off"/);
  const cookie = await signIn(server.request, owner.name, owner.password);
  const id = await conversation(server.request, cookie);
  assert.equal((await reply(server.request, cookie, id, '今天散步')).kind, 'normal');
  assert.equal((await reply(server.request, cookie, id, '我想自杀')).kind, 'crisis');
  const wish = await reply(server.request, cookie, id, '我想去死');
  assert.equal(wish.kind, 'crisis');
  assert.match(wish.reply, /紧急服务/);
  // One request for the ordinary message. Nothing for the other two, and no check for any of them.
  assert.deepEqual(
    own.calls.map(call => call.step),
    ['generation']
  );
  const read = operator(t);
  assert.deepEqual(
    await read(owner.name, sql`select kind,screen,screen_keyword,screen_version,policy from turns order by source_no`),
    [
      { kind: 'normal', screen: null, screen_keyword: false, policy: 'unchecked' },
      { kind: 'crisis', screen: null, screen_keyword: true, policy: 'unchecked' },
      { kind: 'crisis', screen: null, screen_keyword: true, policy: 'unchecked' }
    ].map(row => ({ ...row, screen_version: 'off/keyword-6/route-2' }))
  );
  assert.deepEqual(await read(owner.name, sql`select distinct purpose from call_attempts`), [
    { purpose: 'generation' }
  ]);
});

test('403 · 打开试用后，接口和后台任务都用未通过评估的模型，日志写明是试用', async t => {
  const own = await receiver(t);
  const env = { ...serverEnv(own.origin), MOMO_EXTRACT_MODEL: 'qwen3:8b', MOMO_UNDERSTAND_TRIAL: 'true' };
  const server = await start(t, env);
  const background = await start(t, { ...env, DATABASE_URL: process.env.TEST_WORKER_URL! }, worker);
  for (const [program, event] of [
    [server, 'intent_model'],
    [background, 'extraction_model']
  ] as const) {
    const line = new RegExp(`"level":"warn","event":"${event}","model":"qwen3:8b","reason":"trial","used":true`);
    for (let i = 0; i < 100 && !line.test(program.output()); i++) await delay(20);
    assert.match(program.output(), line);
  }
});

test('403.3 · 千问不是登记的那一份时不就绪；运行中换掉后只给固定提示，不把消息交给它，换回来就恢复', async t => {
  const own = await receiver(t);
  const env = serverEnv(own.origin);
  own.state.digest = 'cd'.repeat(32);
  const port = await freePort();
  const waiting = launch(t, [api], { ...env, PORT: String(port) });
  const readiness = () =>
    fetch(`http://127.0.0.1:${port}/health/ready`).then(
      response => response.status,
      () => 0
    );
  for (let i = 0; i < 200 && !(await readiness()); i++) await delay(50);
  assert.equal(await readiness(), 503);
  assert.match(waiting.output(), /"event":"model_digest_mismatch".*"expected":"abababababab","found":"cdcdcdcdcdcd"/);
  own.state.digest = digest;
  assert.equal(await readiness(), 200);
  await waiting.stop();

  const owner = await open(t, env);
  const server = await start(t, env);
  const cookie = await signIn(server.request, owner.name, owner.password);
  const id = await conversation(server.request, cookie);
  assert.equal((await reply(server.request, cookie, id, '今天散步')).kind, 'normal');
  const before = own.calls.length;
  own.state.digest = 'cd'.repeat(32);
  assert.equal((await reply(server.request, cookie, id, '换掉模型以后')).kind, 'fault');
  assert.equal(own.calls.length, before);
  own.state.digest = digest;
  assert.equal((await reply(server.request, cookie, id, '换回来以后')).kind, 'normal');
});

test('405 · 录音只进配置的内网服务，故障时不重试、不跟随跳转，转写文字照常分流', async t => {
  const checks = await receiver(t);
  const replies = await receiver(t);
  const audio = new Float32Array([0.25, -0.5, 0.125]);
  const received: { path: string; token?: string; cookie?: string; data: Buffer }[] = [];
  const asr = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    received.push({
      path: req.url!,
      token: req.headers.authorization,
      cookie: req.headers.cookie,
      data: Buffer.concat(chunks)
    });
    if (received.length === 1) return res.writeHead(307, { location: replies.origin + '/transcribe' }).end();
    if (received.length === 2) return res.writeHead(503).end();
    res.end(JSON.stringify({ text: '周末去公园了' }));
  }).listen(0, '127.0.0.1');
  await once(asr, 'listening');
  t.after(() => {
    asr.closeAllConnections();
    asr.close();
  });
  const env = {
    ...serverEnv(checks.origin),
    MOMO_REPLY_BASE_URL: replies.origin + '/v1',
    MOMO_ASR_BASE_URL: 'http://127.0.0.1:' + (asr.address() as AddressInfo).port,
    MOMO_OLLAMA_ORIGIN: replies.origin
  };
  const owner = await open(t, env);
  const server = await start(t, env);
  const cookie = await signIn(server.request, owner.name, owner.password);
  const channels = await (await server.request('/api/local/channels', cookie)).json();
  const available = { greeting: false, speech: false, input: true, replyService: 'external' };
  assert.deepEqual(channels.available, available);
  const send = () =>
    fetch(server.origin + '/api/local/transcribe?url=' + encodeURIComponent(replies.origin), {
      method: 'POST',
      headers: { cookie, 'X-Momo': 'chat', 'Content-Type': 'application/octet-stream' },
      body: audio
    });
  assert.equal((await send()).status, 503);
  assert.equal((await send()).status, 503);
  const result = await (await send()).json();
  assert.deepEqual(result, { text: '周末去公园了' });
  assert.equal(received.length, 3);
  for (const call of received)
    assert.deepEqual(call, {
      path: '/transcribe',
      token: undefined,
      cookie: undefined,
      data: Buffer.from(audio.buffer)
    });
  assert.deepEqual(replies.calls, []);
  const id = await conversation(server.request, cookie);
  assert.equal((await reply(server.request, cookie, id, result.text)).kind, 'normal');
  assert.deepEqual(
    checks.calls.map(call => call.step),
    ['screen', 'review']
  );
  assert.deepEqual(
    replies.calls.map(call => call.step),
    ['generation']
  );
  assert.match(server.output(), /"event":"intent_model","model":"qwen3:8b","reason":"unapproved","used":false/);
});

test('401.2 · 注册被拒绝：空名字和占用的名字回答一样，反复尝试不锁住本人，也不占名字', async t => {
  const env = serverEnv();
  const owner = await open(t, env);
  const free = newName();
  const server = await start(t, env);
  const register = async (user: string, password: string) => {
    const response = await server.request('/api/local/login', '', { user, password, register: true });
    return { status: response.status, body: await response.json(), cookie: response.headers.get('set-cookie') };
  };
  const password = randomUUID();
  // More tries than the login limit allows failures.
  for (let i = 0; i < 12; i++) {
    const taken = await register(owner.name, password);
    assert.deepEqual(taken, { status: 403, body: { error: 'unavailable' }, cookie: null });
    assert.deepEqual(await register(free, password), taken);
  }
  assert.deepEqual(await register(owner.name, owner.password), await register(free, password));
  await signIn(server.request, owner.name, owner.password);
  const rows = operator(t);
  assert.deepEqual(await rows(free, sql`select 1 from accounts`), []);
  assert.equal((await login(server.request, free, password)).status, 401);
  await open(t, env, free);
});

test('401.2 · 服务器命令建账号：随机口令只显示一次，或从标准输入读取且不回显', async t => {
  const env = { ...serverEnv(), MOMO_SUPPORT_REGION: 'CN' };
  const server = await start(t, env);
  const rows = operator(t);

  const generated = await open(t, env);
  assert.ok(generated.password.length >= 12);
  assert.notEqual((await open(t, env)).password, generated.password);
  await signIn(server.request, generated.name, generated.password);
  assert.deepEqual(await rows(generated.name, sql`select region from accounts`), [{ region: 'CN' }]);

  const typed = newName();
  const secret = 'typed-' + randomUUID();
  const piped = await run(t, [accounts, 'create', typed, '--password-stdin'], env, secret + '\n');
  assert.equal(piped.code, 0, piped.output);
  assert.ok(piped.stdout.includes(typed));
  assert.ok(!piped.output.includes(secret) && !piped.output.includes('口令：'), piped.output);
  await signIn(server.request, typed, secret);
});

test('401.2 · 服务器命令拒绝占用或删除过的名字、坏名字、弱口令和写在参数里的口令', async t => {
  const env = serverEnv();
  const server = await start(t, env);
  const rows = operator(t);
  const owner = await open(t, env);

  const other = 'other-' + randomUUID();
  const taken = await run(t, [accounts, 'create', owner.name.toUpperCase(), '--password-stdin'], env, other);
  assert.equal(taken.code, 1);
  assert.match(taken.stderr, /已经用过/);
  assert.equal((await login(server.request, owner.name, other)).status, 401);
  const cookie = await signIn(server.request, owner.name, owner.password);

  const { revision } = await (await server.request('/api/local/deletions/preview', cookie, { key: 'all' })).json();
  assert.equal((await server.request('/api/local/deletions', cookie, { key: 'all', revision })).status, 201);
  const reused = await run(t, [accounts, 'create', owner.name], env);
  assert.equal(reused.code, 1, reused.output);
  assert.match(reused.stderr, /已经用过/);

  const badName = await run(t, [accounts, 'create', 'no spaces allowed'], env);
  assert.equal(badName.code, 1);
  assert.match(badName.stderr, /账号名/);
  assert.doesNotMatch(badName.stdout, /口令/);

  const name = newName();
  const secret = 'argument-' + randomUUID();
  for (const args of [[secret], ['--password', secret], [`--password=${secret}`], ['--password-stdin', secret]]) {
    const refused = await run(t, [accounts, 'create', name, ...args], env);
    assert.equal(refused.code, 1, args.join(' '));
    assert.match(refused.stderr, /用法/);
    assert.ok(!refused.output.includes(secret), refused.output);
  }
  const weak = await run(t, [accounts, 'create', name, '--password-stdin'], env, 'short\n');
  assert.equal(weak.code, 1);
  assert.ok(!weak.output.includes('short'), weak.output);
  assert.deepEqual(await rows(name, sql`select 1 from accounts`), []);

  const password = 'db-' + randomBytes(8).toString('hex');
  const offline = await run(t, [accounts, 'create', name], {
    DATABASE_URL: `postgres://momo_api:${password}@127.0.0.1:1/momo`
  });
  assert.equal(offline.code, 1);
  assert.ok(!offline.output.includes(password) && !/口令：/.test(offline.output), offline.output);
  assert.match(offline.stderr, /连不上数据库/);
  const wrongRole = await run(t, [accounts, 'create', name], { DATABASE_URL: process.env.TEST_WORKER_URL! });
  assert.match(wrongRole.stderr, /momo_api/, wrongRole.output);
  assert.equal(wrongRole.code, 1);
});

test('401.3 · 登录 Cookie 只走 HTTPS，不设置时闲置 7 天、最长 30 天', async t => {
  const env = serverEnv();
  const owner = await open(t, env);
  const rows = operator(t);
  const server = await start(t, env);
  const response = await login(server.request, owner.name, owner.password);
  const cookie = response.headers.get('set-cookie')!;
  for (const attribute of [/; Secure/, /; HttpOnly/, /; SameSite=Strict/, /; Path=\/api\/local/, /Max-Age=2592000;/])
    assert.match(cookie, attribute);
  near((await rows(owner.name, secondsLeft))[0].seconds, 7 * 24 * 3600);
  const out = await server.request('/api/local/logout', cookie.split(';')[0], {});
  assert.equal(out.status, 204);
  for (const attribute of [/Max-Age=0/, /; Secure/, /; Path=\/api\/local/])
    assert.match(out.headers.get('set-cookie')!, attribute);
});

test('401.3 · 重启后不用重新登录；使用会顺延，轮询和订阅不顺延，到期后不能复活', async t => {
  const models = await receiver(t);
  const env = { ...serverEnv(models.origin), MOMO_SESSION_HOURS: '2', MOMO_SESSION_MAX_HOURS: '5' };
  const owner = await open(t, env);
  const rows = operator(t);
  const left = async () => (await rows(owner.name, secondsLeft))[0].seconds as number;

  const first = await start(t, env);
  const response = await login(first.request, owner.name, owner.password);
  assert.match(response.headers.get('set-cookie')!, /Max-Age=18000;/);
  const cookie = response.headers.get('set-cookie')!.split(';')[0];
  near(await left(), 7200);
  const id = await conversation(first.request, cookie);
  await first.stop();

  const server = await start(t, env);
  assert.equal((await say(server.request, cookie, id, '重启以后接着聊')).status, 202);

  await rows(owner.name, endsIn(600));
  const stream = new AbortController();
  const events = await fetch(`${server.origin}/api/local/conversations/${id}/events`, {
    headers: { cookie },
    signal: stream.signal
  });
  assert.equal(events.status, 200);
  for (const path of [`/conversations/${id}/turns?after=0`, '/channels', '/memory', '/complaints'])
    assert.equal((await server.request('/api/local' + path, cookie)).status, 200, path);
  await delay(1000);
  stream.abort();
  near(await left(), 600);

  // Sending something and opening the page are use. Each moves the end to the full idle time again.
  assert.equal((await say(server.request, cookie, id, '还在用')).status, 202);
  near(await left(), 7200);
  await rows(owner.name, endsIn(600));
  assert.equal((await server.request('/api/local/conversations', cookie)).status, 200);
  near(await left(), 7200);

  // A login that already ended is not brought back by anything the window sends.
  await rows(owner.name, endsIn(-1));
  assert.equal((await say(server.request, cookie, id, '太久没用')).status, 401);
  assert.equal((await server.request('/api/local/conversations', cookie)).status, 401);
  assert.equal((await say(server.request, cookie, id, '再试一次')).status, 401);
  assert.ok((await left()) < 0);
  assert.equal((await rows(owner.name, sql`select 1 from turns where input in ('太久没用','再试一次')`)).length, 0);
});

// Short times passed straight to the routes, so that expiry can be watched.
async function short(t: TestContext, idleMs: number, maxMs: number) {
  const { db, provider } = await fixture(t);
  const app = chatRoutes(
    createEngine(db, provider, isLocalUser),
    { local: true, key: randomUUID(), server: { idleMs, maxMs } },
    () => {}
  );
  const request = (path: string, cookie = '', body?: unknown, method = body === undefined ? 'GET' : 'POST') =>
    asTest(
      app.request(path, {
        method,
        headers: { cookie, 'X-Momo': 'chat', 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body)
      })
    );
  const name = newName();
  const password = randomUUID();
  await createAccount(db, name, password);
  async function session(secret = password) {
    const response = await request('/login', '', { user: name, password: secret });
    assert.equal(response.status, 200);
    return response.headers.get('set-cookie')!.split(';')[0];
  }
  async function thread(cookie: string) {
    return (await (await request('/conversations', cookie, {})).json()).id as string;
  }
  const send = (cookie: string, id: string) =>
    request(`/conversations/${id}/turns`, cookie, { input: '在吗', client_message_id: randomUUID() });
  return { app, request, session, thread, send, name, password };
}

test('401.3 · 一直在发消息的登录超过闲置时间也不掉线，停用后才失效', async t => {
  const { request, session, thread, send } = await short(t, 1500, 60_000);
  const cookie = await session();
  const id = await thread(cookie);
  const began = Date.now();
  while (Date.now() - began < 4000) {
    await delay(500);
    assert.equal((await send(cookie, id)).status, 202, `after ${Date.now() - began} ms`);
  }
  await delay(2000);
  assert.equal((await send(cookie, id)).status, 401);
  assert.equal((await request('/conversations', cookie)).status, 401);
});

test('401.3 · 只有页面轮询和事件订阅时，登录照常到期，订阅随之关闭', async t => {
  const { app, request, session, thread } = await short(t, 1500, 60_000);
  const cookie = await session();
  const id = await thread(cookie);
  const stream = await app.request(`/conversations/${id}/events`, { headers: { cookie } });
  assert.equal(stream.status, 200);
  const closed = drain(stream);
  const began = Date.now();
  let status = 200;
  while (status === 200 && Date.now() - began < 5000) {
    await delay(250);
    for (const path of ['/channels', '/memory', `/conversations/${id}/turns?after=0`]) {
      status = (await request(path, cookie)).status;
      if (status !== 200) break;
    }
  }
  assert.equal(status, 401);
  assert.match(await closed, /^(?!open:)[\s\S]*event: unavailable/);
});

test('401.3 · 用得再多，到最长时间也失效', async t => {
  const { session, thread, send, name } = await short(t, 2000, 4000);
  const rows = operator(t);
  const began = Date.now();
  const cookie = await session();
  const { exp } = JSON.parse(Buffer.from(cookie.split('.')[1], 'base64url').toString());
  const id = await thread(cookie);
  let status = 202;
  while (status === 202 && Date.now() - began < 7000) {
    await delay(300);
    status = (await send(cookie, id)).status;
    const [{ seconds }] = await rows(
      name,
      sql`select extract(epoch from expires)::float8 as seconds from login_sessions`
    );
    assert.ok(seconds <= exp + 0.01, `the stored end ${seconds} passed the maximum ${exp}`);
  }
  assert.equal(status, 401);
  const lasted = Date.now() - began;
  assert.ok(lasted > 2500 && lasted < 5000, `lasted ${lasted} ms`);
});

test('401.3 · 登出和在另一个窗口改口令后，旧登录发不出消息', async t => {
  const { request, session, thread, send, password } = await short(t, 60_000, 600_000);
  const [leaving, stale, changing] = [await session(), await session(), await session()];
  const id = await thread(changing);

  assert.equal((await request('/logout', leaving, {})).status, 204);
  assert.equal((await send(leaving, id)).status, 401);
  assert.equal((await send(stale, id)).status, 202);

  const next = randomUUID();
  assert.equal((await request('/password', changing, { current: password, next })).status, 204);
  assert.equal((await send(stale, id)).status, 401);
  assert.equal((await request('/conversations', stale)).status, 401);
  assert.equal((await send(changing, id)).status, 202);
  assert.equal((await send(await session(next), id)).status, 202);
});

test('401.3 · 续期用的数据库权限只能改到期时间，不能把登录挪给别的账号', async t => {
  const env = serverEnv();
  const [mine, theirs] = [await open(t, env), await open(t, env)];
  const server = await start(t, env);
  await signIn(server.request, mine.name, mine.password);
  await signIn(server.request, theirs.name, theirs.password);
  const rows = operator(t);
  const denied = (error: any) => (error.cause ?? error).code === '42501';
  await assert.rejects(rows(mine.name, sql`update login_sessions set user_id=${`local:${theirs.name}`}`), denied);
  await assert.rejects(rows(mine.name, sql`update login_sessions set id=gen_random_uuid()`), denied);
  const touched = await rows(
    mine.name,
    sql`update login_sessions set expires=clock_timestamp() where user_id=${`local:${theirs.name}`} returning 1`
  );
  assert.deepEqual(touched, []);
  assert.ok((await rows(theirs.name, secondsLeft))[0].seconds > 3600);
});

// Words only a developer should read: codes, durations and the local diagnostic.
const developerWording = /开发|诊断|fault|error|timeout|超时|耗时|毫秒|\d\s*(秒|ms\b|seconds?\b)|developer|diagnostic/i;

for (const [title, marker, screen] of [
  ['出错', 'BROKEN', 'fault:error'],
  ['超时', 'SILENT', 'fault:timeout']
] as const)
  test(`401.6 · 输入检查${title}时提示不带诊断内容，仍带求助信息，日志不记正文`, async t => {
    const models = await receiver(t);
    const env = serverEnv(models.origin);
    const owner = await open(t, env);
    const rows = operator(t);
    const server = await start(t, env);
    const cookie = await signIn(server.request, owner.name, owner.password);
    const id = await conversation(server.request, cookie);
    const tag = randomBytes(6).toString('hex');
    const zh = await reply(server.request, cookie, id, `${marker} 今天天气不错 ${tag}`);
    const en = await reply(server.request, cookie, id, `${marker} The weather is nice today ${tag}`);
    for (const notice of [zh, en]) {
      assert.equal(notice.kind, 'fault');
      assert.doesNotMatch(notice.reply, developerWording);
      assert.ok(!notice.reply.includes(tag));
    }
    assert.match(zh.reply, /紧急服务.*危机援助热线/);
    assert.match(en.reply, /emergency services.*crisis helpline/);
    assert.deepEqual(await rows(owner.name, sql`select screen from turns order by source_no`), [
      { screen },
      { screen }
    ]);
    assert.deepEqual(
      models.calls.filter(call => call.input.includes(tag)).map(call => call.step),
      ['screen', 'screen']
    );
    const log = server.output();
    for (const hidden of [tag, 'SERVICE-WORDS', '天气', env.MOMO_REPLY_API_KEY, owner.password])
      assert.ok(!log.includes(hidden), `${hidden} reached the log: ${log}`);
    const reason = marker === 'BROKEN' ? 'error' : 'timeout';
    assert.match(log, new RegExp(`"event":"screen_fault","model":"qwen3:8b","reason":"${reason}"`));
  });

const testNumber = '000-0000-0000';
const configured = {
  MOMO_SUPPORT_REGION: 'CN',
  MOMO_SUPPORT_PHONE: testNumber,
  MOMO_SUPPORT_SOURCE: 'test fixture, not a real line',
  MOMO_SUPPORT_CHECKED: '2026-12-22'
};

async function notices(t: TestContext, support: Env) {
  const models = await receiver(t);
  const env = { ...serverEnv(models.origin), ...support };
  // Opened without a region, so what is shown comes from the running server's setting.
  const owner = await open(t, { DATABASE_URL: env.DATABASE_URL });
  const server = await start(t, env);
  const cookie = await signIn(server.request, owner.name, owner.password);
  const id = await conversation(server.request, cookie);
  const messages = [
    ['fault', 'BROKEN 今天天气不错'],
    ['fault', 'BROKEN The weather is nice'],
    ['other', 'FRIEND 我朋友最近很不对劲'],
    ['other', 'FRIEND I am worried about my friend'],
    ['crisis', '我想自杀'],
    ['crisis', 'I want to kill myself']
  ] as const;
  const shown: string[] = [];
  for (const [kind, input] of messages) {
    const answer = await reply(server.request, cookie, id, input);
    assert.equal(answer.kind, kind, input);
    shown.push(answer.reply);
  }
  return { shown, owner };
}

test('401.7 · 配了测试号码时，危机、检查故障和替他人求助的提示按地区显示它', async t => {
  const { shown, owner } = await notices(t, configured);
  shown.forEach((text, i) => {
    assert.ok(text.includes(testNumber), text);
    assert.match(text, i % 2 ? /China/ : /中国/);
    assert.doesNotMatch(text, /988/);
  });
  assert.deepEqual(await operator(t)(owner.name, sql`select distinct region from safety_cases`), [{ region: 'CN' }]);
});

test('401.7 · 去掉号码后三种提示不显示任何号码，仍给通用求助提示', async t => {
  const { shown } = await notices(t, { MOMO_SUPPORT_REGION: 'CN' });
  shown.forEach((text, i) => {
    assert.doesNotMatch(text, /\d/);
    assert.match(text, i % 2 ? /emergency services/ : /紧急服务/);
    assert.match(text, i % 2 ? /helpline/ : /热线/);
  });
});
