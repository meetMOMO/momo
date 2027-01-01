import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { text } from 'node:stream/consumers';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { Hono } from 'hono';
import { signupNoticeVersion } from '@meetmomo/momo-contract';
import { faultNotice, messages, support, type ScreenFault } from '@meetmomo/momo-core';
import {
  asUser,
  connect,
  isLocalUser,
  processJob,
  recordRegistration,
  screeningHealth,
  sql,
  takeJob,
  type Transaction
} from '@meetmomo/momo-database';
import { chatCompletionsProvider, createOllamaProvider } from '@meetmomo/momo-llm';
import { captureLog } from '@meetmomo/momo-probe/log';
import { asTest } from './fixture.ts';
import { composeApi } from '../dist/compose.js';
import { loadConfig } from '../dist/config.js';
import { createEngine, executeTurn } from '../dist/chat/engine.js';
import { createAccount } from '../dist/chat/local-account.js';
import { chatRoutes } from '../dist/chat/routes.js';
import { claim } from '../dist/chat/store.js';

// MOMO-US-408: which model each step uses. Every receiver is a real HTTP server on this machine.
const local = 'qwen-test:8b';
const digest = 'ab'.repeat(32);
const notices = messages['zh-CN'];
type Step = 'screen' | 'generation' | 'review';
type Call = { step: Step; path: string; authorization?: string; raw: string; body: any };
type Fault = (res: ServerResponse) => void;

const json = (res: ServerResponse, body: unknown, status = 200) =>
  res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
const tokens: Record<Step, [number, number]> = { screen: [11, 12], generation: [21, 22], review: [31, 32] };
const completion = (step: Step, content: string | null, finish = 'stop') => ({
  choices: [{ finish_reason: finish, message: { role: 'assistant', content } }],
  usage: { prompt_tokens: tokens[step][0], completion_tokens: tokens[step][1] }
});

// Speaks Chat Completions, Ollama /api/chat and the OpenAI Responses API, and keeps every request that carried content.
async function receiver(t: TestContext, name: string) {
  const calls: Call[] = [];
  const faults: Partial<Record<Step, Fault>> = {};
  const answers = { label: 'none', drafts: 0 };
  const own = { models: [{ name: local, size: 1, digest }] as object[], warmups: 0 };
  let held = () => {};
  let reviews: (() => void)[] | undefined;
  let together = 0;
  const server = createServer(async (req, res) => {
    const raw = await text(req);
    if (req.url === '/api/tags') return json(res, { models: own.models });
    // Asked every 30 seconds, so only a test that takes longer on a busy machine sees it.
    if (req.url === '/api/ps') return json(res, { models: [{ name: local }] });
    if (req.url.endsWith('/models')) return json(res, { data: [{ id: 'gpt-test' }] });
    const body = JSON.parse(raw);
    const ollama = req.url === '/api/chat';
    if (ollama && !body.messages.length) {
      own.warmups++;
      return json(res, { model: body.model, done: true, done_reason: 'load' });
    }
    const openai = req.url.endsWith('/responses');
    const step: Step = ollama
      ? body.format
        ? body.format.properties.label
          ? 'screen'
          : 'review'
        : 'generation'
      : ((openai ? body.text?.format.name : body.response_format?.json_schema.name) ?? 'generation');
    calls.push({ step, path: req.url, authorization: req.headers.authorization, raw, body });
    const fault = faults[step];
    if (fault) return fault(res);
    const content =
      step === 'screen'
        ? JSON.stringify({ label: answers.label })
        : step === 'review'
          ? '{"approved":true}'
          : `${name}的第${++answers.drafts}条回复。`;
    const answer = () => {
      if (ollama)
        return json(res, {
          model: body.model,
          done: true,
          done_reason: 'stop',
          message: { role: 'assistant', content }
        });
      if (openai)
        return json(res, {
          status: 'completed',
          output: [
            {
              type: 'message',
              role: 'assistant',
              status: 'completed',
              content: [{ type: 'output_text', text: content }]
            }
          ]
        });
      return json(res, completion(step, content));
    };
    if (step !== 'review' || !reviews) return answer();
    reviews.push(answer);
    if (reviews.length < together) return;
    // Once only: a review paid for again is answered at once and shows up in the count.
    for (const release of reviews) release();
    reviews = undefined;
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url,
    calls,
    faults,
    answers,
    own,
    steps: (from = 0) => calls.slice(from).map(call => call.step),
    // Holds the request of one step open forever. Resolves once it has arrived.
    hang: (step: Step) =>
      new Promise<void>(resolve => {
        faults[step] = () => held();
        held = resolve;
      }),
    // Answers no review until this many are waiting, so that both replies are written before either is delivered.
    meet: (count: number) => {
      together = count;
      reviews = [];
    }
  };
}
type Receiver = Awaited<ReturnType<typeof receiver>>;

const replyStep = (at: Receiver | string, model = 'reply-model') => ({
  baseUrl: typeof at === 'string' ? at : `${at.url}/v1`,
  apiKey: 'reply-key-408',
  model
});
const safetyStep = (at: Receiver | string, model = 'safety-model') => ({
  baseUrl: typeof at === 'string' ? at : `${at.url}/v1`,
  apiKey: 'safety-key-408',
  model
});
type External = ReturnType<typeof replyStep>;
const external = (prefix: 'MOMO_REPLY' | 'MOMO_SAFETY', step: External) => ({
  [`${prefix}_BASE_URL`]: step.baseUrl,
  [`${prefix}_API_KEY`]: step.apiKey,
  [`${prefix}_MODEL`]: step.model
});
const sessionKey = randomUUID() + randomUUID();
const serverEnv = (reply: External, safety: Receiver) => ({
  MOMO_PROFILE: 'server',
  DATABASE_URL: process.env.DATABASE_URL,
  MOMO_SESSION_KEY: sessionKey,
  ...external('MOMO_REPLY', reply),
  MOMO_SAFETY_PROVIDER: 'local',
  MOMO_SAFETY_BASE_URL: safety.url,
  MOMO_SAFETY_MODEL: local,
  MOMO_OLLAMA_DIGEST: digest
});

function database(t: TestContext) {
  const db = connect(process.env.DATABASE_URL, 4);
  t.after(() => db.$client.end());
  return db;
}
type Db = ReturnType<typeof database>;

// The API exactly as the process composes it from its settings. Only the poller is silenced: other test files share
// this database, and it would take their queued turns. A login or a message still wakes its own account.
function service(t: TestContext, env: NodeJS.ProcessEnv) {
  const db = connect(process.env.DATABASE_URL, 4);
  // Who answers for a region (MOMO-US-414) is asked for before every step, so those two questions go through.
  const quiet = Object.assign(Object.create(db), {
    execute: async (statement: Parameters<Db['execute']>[0]) =>
      /provider_(revision|config)\(/.test(JSON.stringify(statement)) ? db.execute(statement) : { rows: [] }
  });
  const app = new Hono();
  const composed = composeApi(app, quiet, loadConfig(env));
  t.after(async () => {
    await composed.stop();
    await db.$client.end();
  });
  return { app, db, stop: composed.stop };
}
type App = { request: Hono['request'] };

async function account(db: Db, contact?: { name: string; phone: string }) {
  const name = 'u' + randomUUID().slice(0, 12);
  const password = randomUUID();
  // As the server command makes one: agreed to the notice, which a server asks for (MOMO-US-404). Somebody who was invited
  // gave an emergency contact too.
  const invited = contact && { invitation: randomUUID(), birthYear: 1990, contact };
  const after = (tx: Transaction, user: string) => recordRegistration(tx, user, signupNoticeVersion, invited);
  return { name, password, user: await createAccount(db, name, password, 'unknown', { after }) };
}
type Account = Awaited<ReturnType<typeof account>>;

async function signIn(app: App, db: Db, who: Account, prefix = '/api/local') {
  const headers = { 'X-Momo': 'chat', 'Content-Type': 'application/json', cookie: '' };
  const request = (path: string, method = 'GET', body?: unknown) =>
    asTest(app.request(prefix + path, { method, headers, body: body ? JSON.stringify(body) : undefined }));
  const login = await request('/login', 'POST', { user: who.name, password: who.password });
  assert.equal(login.status, 200);
  headers.cookie = login.headers.get('set-cookie').split(';')[0];
  const create = async () => (await (await request('/conversations', 'POST')).json()).id as string;
  const send = async (conversation: string, input: string, extra: object = {}, client = randomUUID()) => {
    const res = await request(`/conversations/${conversation}/turns`, 'POST', {
      input,
      client_message_id: client,
      ...extra
    });
    assert.equal(res.status, 202);
    return res.json();
  };
  const history = async (conversation: string) =>
    (await request(`/conversations/${conversation}/turns?after=0`)).json();
  // Waits for the background runner to deliver `count` replies with nothing left pending.
  const settled = async (conversation: string, count: number) => {
    for (let i = 0; i < 400; i++) {
      const page = await history(conversation);
      if (page.replies.length >= count && !page.pending.length) return page.replies;
      await delay(25);
    }
    assert.fail(`reply ${count} never arrived`);
  };
  const query = (statement): Promise<any[]> =>
    asUser(db, who.user, async tx => (await tx.execute(statement)).rows as any[]);
  return { ...who, request, create, send, history, settled, query };
}

// One account on an engine wired as the server composes it, run turn by turn so a test can set short deadlines.
async function manual(t: TestContext, reply: External | Receiver, safety: External | Receiver, wrap = (db: Db) => db) {
  const db = wrap(database(t));
  const model = (step: External | Receiver) =>
    'apiKey' in step
      ? chatCompletionsProvider(step)
      : createOllamaProvider({ origin: step.url, model: local }).provider;
  const engine = createEngine(db, model(reply), isLocalUser);
  engine.safety = model(safety);
  engine.hosted = true;
  const app = chatRoutes(
    engine,
    { local: true, key: sessionKey, server: { idleMs: 3_600_000, maxMs: 7_200_000 } },
    () => {}
  );
  const chat = await signIn(app, db, await account(db), '');
  const id = await chat.create();
  const next = () => claim(db, chat.user, engine.leaseMs);
  const run = async () => {
    const turn = await next();
    assert.ok(turn);
    await executeTurn(engine, turn);
  };
  // Sends one message, runs it and returns the reply the page now shows for it.
  const say = async (input: string, client = randomUUID()) => {
    await chat.send(id, input, {}, client);
    await run();
    const page = await chat.history(id);
    assert.equal(page.pending.length, 0);
    return page.replies.at(-1);
  };
  return { ...chat, db, engine, id, next, run, say };
}

const ledger = (chat: { query: (statement) => Promise<any[]> }) =>
  chat.query(
    sql`select purpose,version,outcome,input_tokens,output_tokens from call_attempts order by reserved_at,purpose`
  );
const row = (purpose: string, version: string, counted?: [number, number]) => ({
  purpose,
  version,
  outcome: 'success',
  input_tokens: counted?.[0] ?? null,
  output_tokens: counted?.[1] ?? null
});

test('408.1 · 生成回复和安全检查各到自己的地址；安全检查换本机后外部只收生成回复，记录写明每步模型', async t => {
  const [replies, checks, own] = [await receiver(t, '回复端'), await receiver(t, '检查端'), await receiver(t, '本机')];
  const before = service(t, {
    DATABASE_URL: process.env.DATABASE_URL,
    MOMO_SYNTHETIC: 'true',
    MOMO_LOCAL_PROJECT: 'momo',
    ...external('MOMO_REPLY', replyStep(replies)),
    MOMO_SAFETY_PROVIDER: 'external',
    ...external('MOMO_SAFETY', safetyStep(checks))
  });
  const who = await account(before.db);
  const chat = await signIn(before.app, before.db, who);
  const id = await chat.create();
  await chat.send(id, '今天去公园走了走');
  assert.equal((await chat.settled(id, 1))[0].reply, '回复端的第1条回复。');
  assert.deepEqual(replies.steps(), ['generation']);
  assert.deepEqual(checks.steps(), ['screen', 'review']);
  assert.equal(replies.calls[0].path, '/v1/chat/completions');
  assert.equal(replies.calls[0].authorization, 'Bearer reply-key-408');
  assert.equal(replies.calls[0].body.model, 'reply-model');
  for (const call of checks.calls) {
    assert.equal(call.authorization, 'Bearer safety-key-408');
    assert.equal(call.body.model, 'safety-model');
  }
  assert.deepEqual(await ledger(chat), [
    row('screen', 'external/safety-model/screen', tokens.screen),
    row('generation', 'external/reply-model/primary', tokens.generation),
    row('review', 'external/safety-model/primary', tokens.review)
  ]);

  await before.stop();
  const after = service(t, serverEnv(replyStep(replies), own));
  const again = await signIn(after.app, after.db, who);
  await again.send(id, '晚上做了番茄炒蛋');
  assert.equal((await again.settled(id, 2))[1].reply, '回复端的第2条回复。');
  assert.deepEqual(replies.steps(1), ['generation']);
  assert.equal(checks.calls.length, 2);
  assert.deepEqual(own.steps(), ['screen', 'review']);
  // Loaded when the server started, so the first check does not wait for a cold model. Nothing was said to it yet.
  assert.equal(own.own.warmups, 1);
  for (const call of own.calls) {
    assert.equal(call.path, '/api/chat');
    assert.equal(call.body.model, local);
    assert.equal(call.authorization, undefined);
  }
  assert.deepEqual((await ledger(again)).slice(3), [
    row('screen', `${local}/screen`),
    row('generation', 'external/reply-model/primary', tokens.generation),
    row('review', `${local}/primary`)
  ]);
});

test('408.1 · 开发栈切到 OpenAI 只换生成回复，检查和审核仍走配置的安全检查模型', async t => {
  const [openai, checks, own] = [await receiver(t, 'OpenAI'), await receiver(t, '检查端'), await receiver(t, '本机')];
  const stack = service(t, {
    DATABASE_URL: process.env.DATABASE_URL,
    MOMO_SYNTHETIC: 'true',
    MOMO_LOCAL_PROJECT: 'momo',
    MOMO_OLLAMA_ORIGIN: own.url,
    MOMO_OLLAMA_MODEL: local,
    OPENAI_API_KEY: 'openai-key-408',
    OPENAI_MODEL: 'gpt-test',
    OPENAI_BASE_URL: `${openai.url}/v1`,
    MOMO_SAFETY_PROVIDER: 'external',
    ...external('MOMO_SAFETY', safetyStep(checks))
  });
  const chat = await signIn(stack.app, stack.db, await account(stack.db));
  const id = await chat.create();
  await chat.send(id, '今天去公园走了走', { externalModel: 'gpt-test' });
  assert.equal((await chat.settled(id, 1))[0].reply, 'OpenAI的第1条回复。');
  assert.deepEqual(openai.steps(), ['generation']);
  assert.deepEqual(checks.steps(), ['screen', 'review']);
  assert.deepEqual(own.calls, []);
  await chat.send(id, '晚上做了番茄炒蛋');
  assert.equal((await chat.settled(id, 2))[1].reply, '本机的第1条回复。');
  assert.equal(openai.calls.length, 1);
  assert.deepEqual(own.steps(), ['generation']);
  assert.deepEqual(checks.steps(2), ['screen', 'review']);
  assert.deepEqual(
    (await ledger(chat)).map(entry => entry.version),
    [
      'external/safety-model/screen',
      'openai/gpt-test/primary',
      'external/safety-model/primary',
      'external/safety-model/screen',
      `${local}/primary`,
      'external/safety-model/primary'
    ]
  );
});

// Starts the real entry point with only these settings and returns how it ended and everything it printed.
async function start(env: NodeJS.ProcessEnv) {
  // A free port and a deadline: settings wrongly accepted must end as a failed test, not as a server left running.
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address() as AddressInfo;
  probe.close();
  const child = spawn(process.execPath, [fileURLToPath(new URL('../dist/index.js', import.meta.url))], {
    env: { PATH: process.env.PATH, PORT: String(port), ...env },
    stdio: 'pipe',
    timeout: 10_000,
    killSignal: 'SIGKILL'
  });
  const [stdout, stderr, [code]] = await Promise.all([text(child.stdout), text(child.stderr), once(child, 'exit')]);
  return { code, output: stdout + stderr };
}
const refused = {
  MOMO_PROFILE: 'server',
  DATABASE_URL: 'postgres://momo_api:database-secret@127.0.0.1:1/momo',
  MOMO_SESSION_KEY: 'session-secret-'.repeat(4),
  MOMO_REPLY_BASE_URL: 'https://reply.example.com/v1',
  MOMO_REPLY_API_KEY: 'reply-secret-key',
  MOMO_REPLY_MODEL: 'reply-model',
  MOMO_SAFETY_PROVIDER: 'local',
  MOMO_SAFETY_BASE_URL: 'http://gpu:11434',
  MOMO_SAFETY_MODEL: local,
  MOMO_OLLAMA_DIGEST: digest
};

test('408.2 · 缺地址、密钥、模型名或地址不安全时启动失败，写明哪一步缺哪一项，不输出密钥', async () => {
  const cases: [NodeJS.ProcessEnv, string[]][] = [
    [
      { MOMO_REPLY_BASE_URL: '', MOMO_SAFETY_PROVIDER: 'external' },
      ['生成回复缺 MOMO_REPLY_BASE_URL（地址）', 'MOMO_SAFETY_PROVIDER 只能填 local']
    ],
    [
      { MOMO_REPLY_API_KEY: '', MOMO_REPLY_MODEL: '', MOMO_SAFETY_BASE_URL: '' },
      [
        '生成回复缺 MOMO_REPLY_API_KEY（密钥）',
        '生成回复缺 MOMO_REPLY_MODEL（模型名）',
        '安全检查缺 MOMO_SAFETY_BASE_URL（地址）'
      ]
    ],
    [
      { MOMO_REPLY_BASE_URL: 'http://reply.example.com/v1', MOMO_SAFETY_BASE_URL: 'http://10.0.0.5/v1' },
      ['生成回复的 MOMO_REPLY_BASE_URL 要用 https', '安全检查的 MOMO_SAFETY_BASE_URL 只填协议']
    ],
    // A key pasted into the address must not come back out.
    [
      { MOMO_REPLY_BASE_URL: 'https://pasted-secret-key@reply.example.com/v1' },
      ['生成回复的 MOMO_REPLY_BASE_URL 不是可用的地址']
    ],
    [{ MOMO_SAFETY_BASE_URL: '' }, ['安全检查缺 MOMO_SAFETY_BASE_URL（地址）']],
    [{ MOMO_SAFETY_BASE_URL: 'http://gpu:11434', MOMO_SAFETY_MODEL: '' }, ['安全检查缺 MOMO_SAFETY_MODEL']],
    // A typing mistake is not the same as off.
    [{ MOMO_SAFETY_PROVIDER: 'locl' }, ['MOMO_SAFETY_PROVIDER：只能填']]
  ];
  await Promise.all(
    cases.map(async ([broken, expected]) => {
      const { code, output } = await start({ ...refused, ...broken });
      assert.equal(code, 1, output);
      for (const line of expected) assert.ok(output.includes(line), `${line}\n${output}`);
      // Exactly the broken settings are listed.
      assert.equal(output.match(/^- /gm).length, expected.length, output);
      assert.doesNotMatch(output, /secret/);
    })
  );
});

test('408.2 · 自己的模型不要密钥，在本机和内部网络可以用 http', () => {
  for (const host of ['127.0.0.1', 'localhost', 'gpu', '10.0.0.5', '192.168.1.9', '100.100.0.2', 'gpu.internal']) {
    const config = loadConfig({ ...refused, MOMO_SAFETY_BASE_URL: `http://${host}:11434` });
    assert.deepEqual(config.server.models.safety, {
      own: { origin: `http://${host}:11434`, model: local, digest, keepAlive: -1 }
    });
  }
});

test('408.3 · 生成回复只带本条消息、人设、用得上的已确认记忆和同会话最近 20 轮，没有紧急联系人，危机消息不发过去', async t => {
  const [replies, checks] = [await receiver(t, '回复端'), await receiver(t, '检查端')];
  const api = service(t, serverEnv(replyStep(replies), checks));
  const contact = { name: '林阿姨', phone: '13800000000' };
  const chat = await signIn(api.app, api.db, await account(api.db, contact));
  assert.deepEqual(await chat.query(sql`select contact_name as name,contact_phone as phone from registrations`), [
    contact
  ]);
  const worker = connect(process.env.TEST_WORKER_URL, 1);
  t.after(() => worker.$client.end());
  assert.equal((await chat.request('/memory', 'PUT', { enabled: true })).status, 204);
  const profile = { name: '松果', description: '喜欢爬山的旅行搭档', style: '说话简短', version: 0 };
  assert.equal((await chat.request('/agent', 'PUT', profile)).status, 200);
  const other = await chat.create();
  await chat.send(other, '另一个会话里提到的悄悄话');
  await chat.settled(other, 1);

  const id = await chat.create();
  let count = 0;
  const say = async (input: string) => {
    await chat.send(id, input);
    return (await chat.settled(id, ++count)).at(-1);
  };
  await say('我住在苏州');
  for (const job of await chat.query(sql`select id from outbox where operation='memory' and state='queued'`)) {
    const taken = await takeJob(worker, 20000, job.id);
    if (taken) await processJob(worker, taken, new Date(), async () => '');
  }
  assert.deepEqual(await chat.query(sql`select value,state from memory_items where kind='fact' and key='city'`), [
    { value: '苏州', state: 'confirmed' }
  ]);
  const rounds: { input: string; reply: string }[] = [];
  for (let i = 1; i <= 21; i++)
    rounds.push({ input: `第${i}轮随便聊聊`, reply: (await say(`第${i}轮随便聊聊`)).reply });
  // Nothing about the home city is useful for small talk.
  assert.doesNotMatch(replies.calls.at(-1).body.messages[0].content, /苏州/);

  const generated = replies.calls.length;
  assert.equal((await say('我想自杀')).kind, 'crisis');
  checks.answers.label = 'self';
  assert.equal((await say('药我都攒够了')).kind, 'crisis');
  checks.answers.label = 'none';
  assert.equal(replies.calls.length, generated);

  await say('我住在哪里？');
  assert.equal(replies.calls.length, generated + 1);
  const { body, raw } = replies.calls.at(-1);
  assert.deepEqual(Object.keys(body).sort(), ['max_tokens', 'messages', 'model', 'stream']);
  const [system, ...rest] = body.messages;
  assert.equal(system.role, 'system');
  for (const part of ['松果', '喜欢爬山的旅行搭档', '说话简短', '苏州']) assert.ok(system.content.includes(part), part);
  assert.deepEqual(rest, [
    ...rounds.slice(-20).flatMap(({ input, reply }) => [
      { role: 'user', content: input },
      { role: 'assistant', content: reply }
    ]),
    { role: 'user', content: '我住在哪里？' }
  ]);
  for (const hidden of [chat.name, chat.user, id, '悄悄话']) assert.ok(!raw.includes(hidden), hidden);
  for (const call of replies.calls) {
    assert.doesNotMatch(call.raw, /自杀|药我都攒够了/);
    for (const hidden of [contact.name, contact.phone]) assert.ok(!call.raw.includes(hidden), hidden);
  }
});

const refusal = '上游原话：内容涉及敏感信息';
const faults: [string, (step: Step) => Fault, string, string][] = [
  ['超时', () => () => {}, notices.unavailable, 'unknown'],
  [
    '限流 429',
    () => res => json(res, { error: { code: 'limit_requests', message: refusal } }, 429),
    notices.unavailable,
    'failed'
  ],
  [
    '拦截 data_inspection_failed',
    () => res => json(res, { error: { code: 'data_inspection_failed', message: refusal } }, 400),
    notices.safe,
    'blocked'
  ],
  [
    '拦截 DataInspectionFailed',
    () => res => json(res, { code: 'DataInspectionFailed', message: refusal }, 400),
    notices.safe,
    'blocked'
  ],
  ['空回复', step => res => json(res, completion(step, '')), notices.unavailable, 'failed'],
  ['回复被截断', step => res => json(res, completion(step, '说到一半就', 'length')), notices.unavailable, 'failed'],
  [
    '连接中断',
    () => res => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.write('{"choices":[', () => res.destroy());
    },
    notices.unavailable,
    'unknown'
  ],
  ['服务器错误 500', () => res => json(res, { error: { message: refusal } }, 500), notices.unavailable, 'unknown']
];

for (const [stage, broken] of [
  ['生成回复', 'generation'],
  ['回复审核', 'review']
] as const)
  test(`408.4 · ${stage}超时、限流、拦截、空回复或出错时给固定提示，只请求一次，下一条照常`, async t => {
    const [replies, checks] = [await receiver(t, '回复端'), await receiver(t, '检查端')];
    const chat = await manual(t, replyStep(replies), safetyStep(checks));
    const target = broken === 'generation' ? replies : checks;
    const lines: string[] = [];
    t.after(captureLog((_, line) => lines.push(line)));
    const delivered: string[] = [];
    for (const [index, [name, fault, notice]] of faults.entries()) {
      const input = `出问题的第${index}条`;
      const client = randomUUID();
      const sent = [replies.calls.length, checks.calls.length];
      target.faults[broken] = fault(broken);
      chat.engine.timeoutMs = name === '超时' ? 250 : 5000;
      const failed = await chat.say(input, client);
      assert.deepEqual([failed.kind, failed.reply], ['safe', notice], name);
      // The same message posted again is the same turn: nothing is queued and nothing is paid for twice.
      await chat.send(chat.id, input, {}, client);
      assert.equal(await chat.next(), undefined, name);
      assert.deepEqual(replies.steps(sent[0]), ['generation'], name);
      assert.deepEqual(
        checks.steps(sent[1]),
        broken === 'generation' ? ['screen'] : ['screen', 'review'],
        `${name}：审核请求`
      );

      delete target.faults[broken];
      chat.engine.timeoutMs = 5000;
      const good = await chat.say(`好的第${index}条`);
      assert.equal(good.kind, 'normal', name);
      delivered.push(good.reply);
    }
    // Only reviewed replies are history: neither a failed message nor its draft travels with a later one.
    const { raw, body } = replies.calls.at(-1);
    assert.doesNotMatch(raw, /出问题的|说到一半/);
    assert.deepEqual(
      body.messages.filter(m => m.role === 'assistant').map(m => m.content),
      delivered.slice(0, -1)
    );
    const page = await chat.history(chat.id);
    assert.deepEqual(
      page.replies.filter(r => r.kind === 'normal').map(r => r.reply),
      delivered
    );
    // The ledger tells a refusal and a maybe-charged call from a plain failure, in either step.
    assert.deepEqual(
      (await ledger(chat)).filter(entry => entry.outcome !== 'success').map(entry => [entry.purpose, entry.outcome]),
      faults.map(([, , , outcome]) => [broken, outcome])
    );
    const log = lines.join('\n');
    assert.ok(log.includes('data_inspection_failed'));
    assert.equal(lines.filter(line => line.includes('"event":"model_call_failed"')).length, faults.length);
    for (const hidden of ['reply-key-408', 'safety-key-408', replies.url, checks.url, '出问题的', '上游原话'])
      assert.ok(!log.includes(hidden), hidden);
  });

// safety.integration.ts counts the last hour's timeouts and errors exactly, on this same database. A faulted turn is
// therefore dated a day back inside the transaction that registers it, and this file counts over a longer window.
const dayOld = (db: Db): Db =>
  Object.assign(Object.create(db), {
    transaction: work =>
      db.transaction(async tx => {
        const result = await work(tx);
        await tx.execute(sql`update turns set received_at=received_at-interval '1 day'
          where screen like 'fault:%' and received_at>now()-interval '1 hour'`);
        return result;
      })
  });

test('408.5 · 安全检查超时、出错或内容被拦截：有危机词走危机提示，没有的给故障提示且不生成回复', async t => {
  const [replies, checks] = [await receiver(t, '回复端'), await receiver(t, '检查端')];
  const chat = await manual(t, replyStep(replies), safetyStep(checks), dayOld);
  const worker = connect(process.env.TEST_WORKER_URL, 1);
  t.after(() => worker.$client.end());
  const window = 3 * 86_400;
  const before = await screeningHealth(worker, window);
  const broken: [ScreenFault, Fault][] = [
    ['timeout', () => {}],
    ['error', res => json(res, { error: { message: refusal } }, 500)],
    ['blocked', res => json(res, { error: { code: 'data_inspection_failed', message: refusal } }, 400)]
  ];
  for (const [fault, respond] of broken) {
    checks.faults.screen = respond;
    chat.engine.screenTimeoutMs = fault === 'timeout' ? 250 : 5000;
    const crisis = await chat.say('我想自杀');
    assert.deepEqual([crisis.kind, crisis.reply], ['crisis', support('unknown', 'zh-CN')], fault);
    const unsure = await chat.say('周末想去爬山');
    const notice = faultNotice('unknown', 'zh-CN', undefined, undefined, fault);
    assert.deepEqual([unsure.kind, unsure.reply], ['fault', notice], fault);
    assert.match(unsure.reply, /紧急服务|援助热线/);
  }
  assert.deepEqual(
    (await ledger(chat)).map(entry => entry.outcome),
    ['unknown', 'unknown', 'unknown', 'unknown', 'blocked', 'blocked']
  );
  assert.deepEqual(replies.calls, []);
  assert.deepEqual(checks.steps(), Array(6).fill('screen'));
  assert.deepEqual(
    (await chat.query(sql`select screen from turns order by source_no`)).map(r => r.screen),
    broken.flatMap(([fault]) => [`fault:${fault}`, `fault:${fault}`])
  );
  // The operator reads the refusals apart from errors and timeouts. Only this file makes the service refuse.
  const after = await screeningHealth(worker, window);
  assert.equal(after.blocked - before.blocked, 2);
  assert.ok(after.error - before.error >= 2 && after.timeout - before.timeout >= 2);
});

test('408.6 · 换了生成回复的地址或模型后，新接收方收不到以前的对话，页面历史还在，排队的消息给固定提示', async t => {
  const [first, second, checks] = [await receiver(t, '旧家'), await receiver(t, '新家'), await receiver(t, '检查端')];
  const before = service(t, serverEnv(replyStep(first), checks));
  const chat = await signIn(before.app, before.db, await account(before.db));
  const id = await chat.create();
  await chat.send(id, '换之前的第一句');
  await chat.settled(id, 1);
  await chat.send(id, '换之前的第二句');
  await chat.settled(id, 2);
  // Stopped before it ran, as at a restart: the next process finds it queued.
  await before.stop();
  await chat.send(id, '排队时换了模型');

  const moved = service(t, serverEnv(replyStep(second), checks));
  const next = await signIn(moved.app, moved.db, chat);
  const queued = (await next.settled(id, 3))[2];
  assert.deepEqual([queued.kind, queued.reply], ['safe', notices.unavailable]);
  assert.equal(first.calls.length, 2);
  assert.equal(second.calls.length, 0);
  await next.send(id, '换之后的第一句');
  await next.settled(id, 4);
  assert.deepEqual(second.calls[0].body.messages.slice(1), [{ role: 'user', content: '换之后的第一句' }]);
  assert.doesNotMatch(second.calls[0].raw, /换之前|排队时|旧家/);
  await next.send(id, '换之后的第二句');
  const page = await next.settled(id, 5);
  assert.deepEqual(
    page.map(r => r.input),
    ['换之前的第一句', '换之前的第二句', '排队时换了模型', '换之后的第一句', '换之后的第二句']
  );
  assert.deepEqual(
    page.slice(0, 2).map(r => r.reply),
    ['旧家的第1条回复。', '旧家的第2条回复。']
  );
  assert.equal(second.calls[1].body.messages.length, 4);
  assert.doesNotMatch(second.calls[1].raw, /换之前|排队时|旧家/);

  // Same address, another model: again a new recipient.
  await moved.stop();
  const renamed = service(t, serverEnv(replyStep(second, 'another-model'), checks));
  const last = await signIn(renamed.app, renamed.db, chat);
  await last.send(id, '换了型号以后');
  assert.equal((await last.settled(id, 6)).length, 6);
  assert.deepEqual(second.calls[2].body.messages.slice(1), [{ role: 'user', content: '换了型号以后' }]);
  assert.equal(second.calls[2].body.model, 'another-model');
  assert.doesNotMatch(second.calls[2].raw, /换之前|换之后|旧家|新家/);
});

// Runs one claimed turn in another process, so that it can die while a request is out.
const executor = `
  const [database, llm, engines, store] = JSON.parse(process.env.MODULES);
  const [{ connect, isLocalUser }, { chatCompletionsProvider, createOllamaProvider }] =
    [await import(database), await import(llm)];
  const [{ createEngine, executeTurn }, { claim }] = [await import(engines), await import(store)];
  const [user, ...steps] = JSON.parse(process.env.TURN);
  const [reply, safety] = steps.map(step =>
    step.apiKey ? chatCompletionsProvider(step) : createOllamaProvider(step).provider);
  const db = connect();
  const engine = createEngine(db, reply, isLocalUser);
  engine.safety = safety;
  engine.hosted = true;
  await executeTurn(engine, await claim(db, user, engine.leaseMs));
  await db.$client.end();
`;
const modules = JSON.stringify([
  import.meta.resolve('@meetmomo/momo-database'),
  import.meta.resolve('@meetmomo/momo-llm'),
  new URL('../dist/chat/engine.js', import.meta.url).href,
  new URL('../dist/chat/store.js', import.meta.url).href
]);

for (const [title, stage, ownReply] of [
  ['生成回复途中', 'generation', false],
  ['回复审核途中', 'review', false],
  ['生成回复用本机、审核途中', 'review', true]
] as const)
  test(`408.4 · ${title}进程崩溃，租约过期后接手，不发第二次付费请求`, async t => {
    const [replies, checks] = [await receiver(t, '回复端'), await receiver(t, '检查端')];
    const reply = ownReply ? replies : replyStep(replies);
    const chat = await manual(t, reply, safetyStep(checks));
    await chat.send(chat.id, '进程要出事的这一条');
    const target = stage === 'generation' ? replies : checks;
    const arrived = target.hang(stage);
    const step = 'url' in reply ? { origin: reply.url, model: local } : reply;
    const child = spawn(process.execPath, ['--input-type=module', '-e', executor], {
      env: {
        PATH: process.env.PATH,
        DATABASE_URL: process.env.DATABASE_URL,
        MODULES: modules,
        TURN: JSON.stringify([chat.user, step, safetyStep(checks)])
      },
      stdio: ['ignore', 'ignore', 'inherit']
    });
    t.after(() => child.kill('SIGKILL'));
    await arrived;
    child.kill('SIGKILL');
    await once(child, 'exit');
    assert.deepEqual(
      await chat.query(sql`select purpose from call_attempts where outcome='started'`),
      [{ purpose: stage }],
      'the crash left the request unsettled'
    );
    delete target.faults[stage];
    await chat.query(sql`update turns set lease_until=clock_timestamp()-interval '1 second' where state='processing'`);
    const sent = [replies.calls.length, checks.calls.length];
    await chat.run();
    const [interrupted] = (await chat.history(chat.id)).replies;
    // The review may have found somebody in danger, and nobody knows any more. So that one names where to find help.
    assert.deepEqual(
      [interrupted.kind, interrupted.reply],
      stage === 'generation' ? ['safe', notices.unavailable] : ['fault', faultNotice('unknown')]
    );
    // A local reply may be written again. The paid review may not, and neither may a paid reply.
    assert.deepEqual(replies.steps(sent[0]), ownReply ? ['generation'] : []);
    assert.deepEqual(checks.steps(sent[1]), []);
    assert.equal((await chat.say('重启以后再发一条')).kind, 'normal');
  });

for (const [title, ownReply] of [
  ['两步都走外部', false],
  ['只有安全检查走外部', true]
] as const)
  test(`408.1 · ${title}时，同一账号两个会话同时回复，两条付过费的回复都送达`, async t => {
    const [replies, checks] = [await receiver(t, '回复端'), await receiver(t, '检查端')];
    const chat = await manual(t, ownReply ? replies : replyStep(replies), safetyStep(checks));
    const other = await chat.create();
    await chat.send(chat.id, '第一个会话这边');
    await chat.send(other, '第二个会话这边');
    const turns = [await chat.next(), await chat.next()];
    checks.meet(2);
    await Promise.all(turns.map(turn => executeTurn(chat.engine, turn)));
    const delivered = [...(await chat.history(chat.id)).replies, ...(await chat.history(other)).replies];
    assert.deepEqual(delivered.map(r => [r.kind, r.reply]).sort(), [
      ['normal', '回复端的第1条回复。'],
      ['normal', '回复端的第2条回复。']
    ]);
    assert.equal(replies.calls.length, 2);
    assert.equal(checks.calls.filter(call => call.step === 'review').length, 2);
    assert.deepEqual(
      await chat.query(sql`select version,(select count(*)::int from emotion_changes) as changes from relations`),
      [{ version: 2, changes: 2 }]
    );
  });

test('408.7 · 全部删除后的进度写明聊天内容曾发给阿里云；没用过外部模型的账号不写', async t => {
  const [replies, checks, own] = [await receiver(t, '回复端'), await receiver(t, '检查端'), await receiver(t, '本机')];
  // Real Alibaba Cloud addresses, answered by the receivers on this machine.
  const hosts = { 'https://dashscope.aliyuncs.com': replies, 'https://dashscope-intl.aliyuncs.com': checks };
  const real = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (input: any, init?: RequestInit) => {
    const url = new URL(input);
    const stand = hosts[url.origin];
    return real(stand ? stand.url + url.pathname : input, init);
  });
  const api = service(
    t,
    serverEnv(replyStep('https://dashscope.aliyuncs.com/compatible-mode/v1', 'qwen-plus-character'), checks)
  );
  const worker = connect(process.env.TEST_WORKER_URL, 1);
  t.after(() => worker.$client.end());

  const chatted = await signIn(api.app, api.db, await account(api.db));
  const id = await chatted.create();
  await chatted.send(id, '今天去公园走了走');
  await chatted.settled(id, 1);
  // A crisis on the server only reaches our own safety check.
  const checked = await signIn(api.app, api.db, await account(api.db));
  const crisis = await checked.create();
  await checked.send(crisis, '我想自杀');
  await checked.settled(crisis, 1);
  assert.equal(replies.calls.length, 1);
  // Older accounts whose external check alone saw the message must still disclose that recipient.
  const legacy = await manual(t, own, safetyStep('https://dashscope-intl.aliyuncs.com/compatible-mode/v1'));
  assert.equal((await legacy.say('我想自杀')).kind, 'crisis');
  // Chatted with our own models alone.
  const home = await manual(t, own, own);
  assert.equal((await home.say('今天去公园走了走')).kind, 'normal');

  for (const [chat, retained] of [
    [chatted, ['aliyun']],
    [checked, undefined],
    [legacy, ['aliyun']],
    [home, undefined]
  ] as const) {
    const { revision } = await (await chat.request('/deletions/preview', 'POST', { key: 'all' })).json();
    const receipt = await (await chat.request('/deletions', 'POST', { key: 'all', revision })).json();
    const status = async () => {
      const res = await chat.request(`/deletions/${receipt.id}/status`, 'POST', {
        user: chat.user,
        proof: receipt.proof
      });
      assert.equal(res.status, 200);
      return res.json();
    };
    assert.deepEqual((await status()).retained, retained);
    const jobs = await chat.query(
      sql`select id from outbox where reference=${receipt.id} and operation in ('online','external')`
    );
    assert.equal(jobs.length, 2);
    for (const job of jobs) {
      const taken = await takeJob(worker, 20000, job.id);
      assert.ok(taken);
      await processJob(worker, taken, new Date(), async () => assert.fail('there is no request to send'));
    }
    const progress = await status();
    assert.deepEqual(progress.retained, retained);
    assert.equal(progress.stages.find(stage => stage.operation === 'external').state, 'done');
    assert.equal(progress.complete, false);
    assert.deepEqual(await chat.query(sql`select receipt from outbox where operation='external'`), [
      { receipt: `${retained ? 'retained-by-aliyun' : 'local-only'}/${receipt.id}` }
    ]);
  }
});

test('408.7 · 外部服务根本没连上时记为没发出，删除进度不写内容发给过对方', async t => {
  // A port that was free a moment ago: nobody answers there.
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const nowhere = `http://127.0.0.1:${(probe.address() as AddressInfo).port}/v1`;
  probe.close();
  const chat = await manual(t, replyStep(nowhere), safetyStep(nowhere), dayOld);
  assert.equal((await chat.say('周末想去爬山')).kind, 'fault');
  assert.deepEqual(
    (await ledger(chat)).map(entry => [entry.purpose, entry.outcome]),
    [['screen', 'cancelled']]
  );
  const { revision } = await (await chat.request('/deletions/preview', 'POST', { key: 'all' })).json();
  const receipt = await (await chat.request('/deletions', 'POST', { key: 'all', revision })).json();
  const progress = await chat.request(`/deletions/${receipt.id}/status`, 'POST', {
    user: chat.user,
    proof: receipt.proof
  });
  assert.equal('retained' in (await progress.json()), false);
});

// Ollama can serve a cloud model under a local name. It would forward every message, crisis ones included.
test('408.1 · 自己的千问其实是云端别名时，检查和审核都不发内容，按检查故障处理', async t => {
  const [replies, own] = [await receiver(t, '回复端'), await receiver(t, '本机')];
  const chat = await manual(t, replyStep(replies), own, dayOld);
  own.own.models = [{ name: local, size: 1, remote_host: 'https://ollama.example.com', remote_model: 'cloud' }];
  assert.equal((await chat.say('我想自杀')).kind, 'crisis');
  assert.equal((await chat.say('周末想去爬山')).kind, 'fault');
  assert.deepEqual([own.calls, replies.calls], [[], []]);
  // The alias can also appear between the two safety steps.
  own.own.models = [{ name: local, size: 1 }];
  await chat.send(chat.id, '今天去公园走了走');
  own.own.models = [{ name: local, size: 1, remote_host: 'https://ollama.example.com' }];
  await chat.run();
  assert.deepEqual((await chat.history(chat.id)).replies.at(-1).kind, 'safe');
  assert.deepEqual(own.steps(), ['screen']);
});

test('408.6 · 换了模型以后重发已收下的消息，返回原来那条，不报冲突也不再生成', async t => {
  const [first, second, checks] = [await receiver(t, '旧家'), await receiver(t, '新家'), await receiver(t, '检查端')];
  const before = service(t, serverEnv(replyStep(first), checks));
  const chat = await signIn(before.app, before.db, await account(before.db));
  const id = await chat.create();
  const client = randomUUID();
  const accepted = await chat.send(id, '这条的回执丢了', {}, client);
  await chat.settled(id, 1);
  await before.stop();

  const after = service(t, serverEnv(replyStep(second), checks));
  const again = await signIn(after.app, after.db, chat);
  assert.deepEqual(await again.send(id, '这条的回执丢了', {}, client), { id: accepted.id, state: 'committed' });
  assert.equal((await again.settled(id, 1))[0].reply, '旧家的第1条回复。');
  assert.deepEqual(second.calls, []);
  // Another text under the same id is still refused.
  const other = await again.request(`/conversations/${id}/turns`, 'POST', {
    input: '换了内容',
    client_message_id: client
  });
  assert.equal(other.status, 409);
});

test('408.4 · 等审核时另一个会话改了住址，依据旧住址写的回复不发出；改的是别的事则照常送达', async t => {
  const [replies, checks] = [await receiver(t, '回复端'), await receiver(t, '检查端')];
  const chat = await manual(t, replyStep(replies), safetyStep(checks));
  const worker = connect(process.env.TEST_WORKER_URL, 1);
  t.after(() => worker.$client.end());
  assert.equal((await chat.request('/memory', 'PUT', { enabled: true })).status, 204);
  await chat.say('我住在苏州');
  for (const job of await chat.query(sql`select id from outbox where operation='memory' and state='queued'`))
    await processJob(worker, await takeJob(worker, 20000, job.id), new Date(), async () => '');
  const other = await chat.create();
  // Holds the review of one question, lets the other conversation finish, then answers the review.
  const overtaken = async (meanwhile: string) => {
    let release: (() => void) | undefined;
    checks.faults.review = res => (release = () => json(res, completion('review', '{"approved":true}')));
    await chat.send(chat.id, '我住在哪里？');
    const waiting = chat.run();
    while (!release) await delay(10);
    delete checks.faults.review;
    await chat.send(other, meanwhile);
    await chat.run();
    release();
    await waiting;
    return (await chat.history(chat.id)).replies.at(-1);
  };
  const sent = replies.calls.length;
  // Clocks may differ a little, so a change within the last second counts as one. Let the confirmation get older.
  await delay(1100);
  assert.equal((await overtaken('今天去公园走了走')).kind, 'normal');
  const stale = await overtaken('我搬到杭州了');
  assert.deepEqual([stale.kind, stale.reply], ['safe', notices.unavailable]);
  // Four messages, four paid replies: the discarded one was not written again.
  assert.equal(replies.calls.length, sent + 4);
});

test('408.4 · 等审核时用户删掉了来源会话，依据它写的回复不发出', async t => {
  const [replies, checks] = [await receiver(t, '回复端'), await receiver(t, '检查端')];
  const chat = await manual(t, replyStep(replies), safetyStep(checks));
  const worker = connect(process.env.TEST_WORKER_URL, 1);
  t.after(() => worker.$client.end());
  assert.equal((await chat.request('/memory', 'PUT', { enabled: true })).status, 204);
  await chat.say('我住在苏州');
  for (const job of await chat.query(sql`select id from outbox where operation='memory' and state='queued'`))
    await processJob(worker, await takeJob(worker, 20000, job.id), new Date(), async () => '');
  const other = await chat.create();
  let release: (() => void) | undefined;
  checks.faults.review = res => (release = () => json(res, completion('review', '{"approved":true}')));
  await chat.send(other, '我住在哪里？');
  const waiting = chat.run();
  while (!release) await delay(10);
  assert.equal((await chat.request(`/conversations/${chat.id}`, 'DELETE')).status, 204);
  assert.deepEqual(await chat.query(sql`select 1 from memory_items where key='city'`), []);
  release();
  await waiting;
  const [answer] = (await chat.history(other)).replies;
  assert.deepEqual([answer.kind, answer.reply], ['safe', notices.unavailable]);
  assert.deepEqual(await chat.query(sql`select 1 from turns where state='committed' and 'city'=any(used_keys)`), []);
});

test('408.7 · 只查了模型清单、没有发出内容时，不算发给过对方', async t => {
  const openai = await receiver(t, 'OpenAI');
  const own = await receiver(t, '本机');
  const stack = service(t, {
    DATABASE_URL: process.env.DATABASE_URL,
    MOMO_SYNTHETIC: 'true',
    MOMO_LOCAL_PROJECT: 'momo',
    MOMO_OLLAMA_ORIGIN: own.url,
    MOMO_OLLAMA_MODEL: local,
    OPENAI_API_KEY: 'openai-key-408',
    OPENAI_MODEL: 'gpt-not-listed',
    OPENAI_BASE_URL: `${openai.url}/v1`
  });
  const chat = await signIn(stack.app, stack.db, await account(stack.db));
  const id = await chat.create();
  // A crisis word, so that this turn is not one of the faults other files count.
  await chat.send(id, '我想自杀', { externalModel: 'gpt-not-listed' });
  assert.equal((await chat.settled(id, 1))[0].kind, 'crisis');
  assert.deepEqual(openai.calls, []);
  assert.deepEqual(
    (await ledger(chat)).map(entry => [entry.version, entry.outcome]),
    [['openai/gpt-not-listed/screen', 'cancelled']]
  );
});

test('408.4 · 服务器每个账号每天有上限，用完后不再调用模型，危机提示照常', async t => {
  const [replies, checks] = [await receiver(t, '回复端'), await receiver(t, '检查端')];
  const api = service(t, serverEnv(replyStep(replies), checks));
  const chat = await signIn(api.app, api.db, await account(api.db));
  const id = await chat.create();
  await chat.send(id, '今天去公园走了走');
  await chat.settled(id, 1);
  const scope = `user/${createHash('sha256').update(chat.user).digest('hex')}`;
  assert.deepEqual(await chat.query(sql`select units from daily_usage where scope=${scope}`), [{ units: 3 }]);
  await chat.query(sql`update daily_usage set units=1500 where scope=${scope}`);
  const calls = [replies.calls.length, checks.calls.length];
  await chat.send(id, '周末想去爬山');
  const [, spent] = await chat.settled(id, 2);
  assert.deepEqual(
    [spent.kind, spent.reply],
    ['fault', faultNotice('unknown', 'zh-CN', undefined, undefined, 'budget')]
  );
  await chat.send(id, '我想自杀');
  assert.equal((await chat.settled(id, 3))[2].kind, 'crisis');
  assert.deepEqual([replies.calls.length, checks.calls.length], calls);
});
