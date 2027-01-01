// Shared by live-diagnostic.mjs, screen-local.mjs and the two captures in review/ when they use the model settings of
// MOMO-US-408: which models a run talks to, what it may cost, and the real chat engine on a temporary database. Synthetic
// accounts and messages only.
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';

export const option = (args, name) => args.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3);

// Without `--models=env` a run stays on our own Ollama, as before.
export function usesSettings(args) {
  const models = option(args, 'models');
  if (models !== undefined && models !== 'env')
    throw new Error('--models 只能填 env，表示用 MOMO_REPLY_* 和 MOMO_SAFETY_*');
  return models === 'env';
}

const local = env => ({ origin: env.MOMO_OLLAMA ?? 'http://127.0.0.1:11434', model: 'qwen3:8b' });
// The API reads and checks these settings itself, so the same mistakes stop a run here, in the same words.
export async function readModels(env = process.env) {
  if (!['', 'local'].includes(env.MOMO_SAFETY_PROVIDER?.trim() ?? ''))
    throw new Error('评测只用自己的千问检查消息，危机句子不能发给外部。请设 MOMO_SAFETY_PROVIDER=local');
  const { loadConfig } = await import('../apps/api/dist/config.js');
  const given = Object.entries(env).filter(([name]) => /^MOMO_(?:REPLY|SAFETY)_/.test(name));
  try {
    const { models } = loadConfig({
      ...Object.fromEntries(given),
      MOMO_SYNTHETIC: 'true',
      MOMO_LOCAL_PROJECT: 'momo',
      DATABASE_URL: 'unused',
      MOCK_ORIGIN: 'http://127.0.0.1'
    }).local;
    return { reply: models.reply, own: models.safety?.own ?? local(env) };
  } catch (error) {
    if (!error.problems) throw error;
    throw new Error('请先改好这些设置：\n' + error.problems.map(problem => `- ${problem}`).join('\n'), {
      cause: error
    });
  }
}

export function needReply(step) {
  if (!step) throw new Error('缺 MOMO_REPLY_BASE_URL、MOMO_REPLY_API_KEY 和 MOMO_REPLY_MODEL，见故事 408');
  return step;
}

async function ownAddress(origin) {
  const { endpointProblem } = await import('../packages/llm/dist/index.js');
  if (endpointProblem(origin, true)) throw new Error('MOMO_OLLAMA 要填本机或自己网络里的地址');
  return new URL(origin).origin;
}

// Asked before every sentence of a batch that can be used only once, so one lost connection is not the end of it. The
// error of fetch would name the address.
async function installed(origin) {
  const address = new URL('/api/tags', await ownAddress(origin));
  for (let tries = 1; tries <= 3; tries++) {
    if (tries > 1) await pause(500);
    const listed = await fetch(address, { redirect: 'error', signal: AbortSignal.timeout(5000) })
      .then(response => response.json())
      .catch(() => undefined);
    if (Array.isArray(listed?.models)) return listed.models;
  }
  throw new Error('连不上自己的千问，请看看它有没有打开，设置里的地址对不对');
}

// The whole fingerprint of the model that is installed now. Another build of it keeps the name.
export async function fingerprint({ origin, model }) {
  const found = (await installed(origin)).find(
    m => m.name === model && !m.remote_host && !m.remote_model && m.size > 0
  );
  if (!/^[a-f0-9]{64}$/.test(found?.digest)) throw new Error(`自己的千问里没有 ${model}`);
  return found.digest;
}

// What a capture that people judge runs on (MOMO-US-207, MOMO-US-011): the settings, or the one model of the regression,
// which then also writes the replies. `names` goes into the record. `target` in it is a hash of where the reply model is
// and what it is called, because the same name at another service can be another model. `check` fails once our own model
// is another build.
export const regression = {
  origin: 'http://127.0.0.1:11434',
  model: 'qwen3:8b',
  digest: '500a1f067a9f782620b40bee6f7b0c89e17ae61f686b92c24933e4ca4b2b8b41'
};
export async function captureModels(settings) {
  let own = regression;
  let names = { model: own.model, digest: own.digest };
  let step;
  if (settings) {
    const { MOMO_SAFETY_PROVIDER: chosen, MOMO_OLLAMA_DIGEST: pinned } = process.env;
    const models = await readModels();
    step = needReply(models.reply);
    // The tools of 409 then use the Qwen on this machine. Here that would spend a batch on a model that will not go live.
    if (!chosen?.trim())
      throw new Error('缺 MOMO_SAFETY_PROVIDER、MOMO_SAFETY_BASE_URL 和 MOMO_SAFETY_MODEL，见故事 408');
    // The database tools started later have no use for the key.
    delete process.env.MOMO_REPLY_API_KEY;
    own = { ...models.own, digest: await fingerprint(models.own) };
    if (pinned?.trim() && !own.digest.startsWith(pinned.trim()))
      throw new Error(`自己的千问 ${own.model} 的指纹和 MOMO_OLLAMA_DIGEST 不一样，不是服务器上的那一份`);
    const { chatCompletionsProvider, modelLabel } = await import('../packages/llm/dist/index.js');
    const reply = chatCompletionsProvider(step);
    names = { model: modelLabel(reply), target: reply.external.target, checks: own.model, digest: own.digest };
  }
  return {
    step,
    own,
    names,
    async check() {
      if ((await fingerprint(own)) !== own.digest) throw new Error(`自己的千问 ${own.model} 换成了另一份`);
    }
  };
}

export async function ownModel(own = local(process.env)) {
  const { createOllamaProvider } = await import('../packages/llm/dist/index.js');
  const ollama = createOllamaProvider({ ...own, origin: await ownAddress(own.origin) });
  const { state } = await ollama.modelStatus();
  if (state !== 'ready')
    throw new Error(`自己的千问没有准备好：${state === 'missing' ? '没有' : '连不上'} ${own.model}`);
  // Loading the model must not count as the first check timing out.
  await ollama.warmup();
  return ollama.provider;
}

// Yuan per million tokens, from https://help.aliyun.com/zh/model-studio/role-play as read on 2027-01-01. It holds for the
// Beijing address only: Singapore costs about five times as much. Any other model or address needs --price.
const listed = { input: 0.8, output: 2, source: '阿里云官网 2027-01-01 的北京地域价格' };
export function priceOf({ baseUrl, model }, given) {
  if (given !== undefined) {
    const [, input, output] = given.match(/^(\d+(?:\.\d+)?),(\d+(?:\.\d+)?)$/) ?? [];
    if (!input) throw new Error('--price 填每百万 token 的输入和输出单价（元），例如 --price=0.8,2');
    return { input: Number(input), output: Number(output), source: '--price 给的价格' };
  }
  const beijing = new URL(baseUrl).hostname.endsWith('.cn-beijing.maas.aliyuncs.com');
  return beijing && model === 'qwen-plus-character' ? listed : undefined;
}
const cost = (price, { input, output }) => (input * price.input + output * price.output) / 1e6;
export const yuan = amount => (amount < 0.01 ? '不到 0.01 元' : `${Number(amount.toPrecision(2))} 元`);

// The most one request can hold: the instructions (at most about 4000 characters) and 4000 characters of history, at one
// token a character, and the reply limit in chat-completions.ts. A real request is a fraction of this.
export const ceiling = { input: 8000, output: 768 };
// Prints what a run would send and answers whether it may start. The number has to be repeated, so a command copied from
// another run, or from before the questions changed, does not spend anything.
export function mayPay(args, { model, requests, price }, print = console.log) {
  print(`这次最多向 ${model} 发 ${requests} 次请求，按付费接口处理。`);
  print(
    price
      ? `费用最多约 ${yuan(requests * cost(price, ceiling))}：${price.source}（每百万 token 输入 ${price.input} 元、输出 ${price.output} 元），每次按上限 ${ceiling.input} 输入、${ceiling.output} 输出 token 算，实际会少很多。`
      : '费用未知：没有这个模型和地址的价格。可以用 --price=输入,输出 填每百万 token 的单价（元）。'
  );
  if (option(args, 'pay') === String(requests)) return true;
  print(`还没有发出请求。确认要付费，就在命令末尾加上 --pay=${requests} 再运行。`);
  return false;
}

// Tokens as the service counted them. A failed call can have been charged without a count, so those are listed apart. One
// turned away by the rate limit was not.
export function spent(calls, price) {
  const counted = calls.filter(call => call.usage);
  const rateLimited = calls.filter(call => call.status === 429).length;
  const tokens = counted.reduce(
    (sum, { usage }) => ({ input: sum.input + usage.input, output: sum.output + usage.output }),
    { input: 0, output: 0 }
  );
  return {
    requests: calls.length,
    rateLimited,
    uncounted: calls.length - counted.length - rateLimited,
    tokens,
    ...(price ? { yuan: cost(price, tokens) } : {})
  };
}
export function receipt(model, calls, price) {
  const { requests, tokens, uncounted, yuan: paid } = spent(calls, price);
  return `发给 ${model} ${requests} 次，输入 ${tokens.input}、输出 ${tokens.output} 个 token，${paid === undefined ? '费用未知' : `约 ${yuan(paid)}`}${uncounted ? `，另有 ${uncounted} 次没有返回用量，可能也收费` : ''}。以服务商账单为准。`;
}

// Sees every request to the reply model where it leaves this process, whoever sends it, and keeps the answer before the
// chat rules correct it. `address` is an outside service. The same Ollama may also run the checks, so there only a request
// made while writing a reply counts. Nothing is sent beyond the number the operator agreed to.
const writing = new AsyncLocalStorage();
export function watchReplies(address, limit = Infinity) {
  const send = globalThis.fetch;
  const calls = [];
  // Written the way the provider writes it, or a capital letter in the setting would let every request go uncounted.
  const base = address && new URL(address).href.replace(/\/+$/, '');
  globalThis.fetch = async (url, init) => {
    const turn = writing.getStore();
    if (!turn && !(base && String(url).startsWith(base))) return send(url, init);
    if (calls.length >= limit) throw new Error('over the agreed number of requests');
    const { messages } = JSON.parse(init.body);
    const call = { input: messages.at(-1)?.content, messages };
    calls.push(call);
    if (turn) turn.call = call;
    const response = await send(url, init);
    call.status = response.status;
    const body = await response
      .clone()
      .json()
      .catch(() => undefined);
    call.draft = (body?.choices?.[0]?.message ?? body?.message)?.content;
    if (body?.usage) call.usage = { input: body.usage.prompt_tokens, output: body.usage.completion_tokens };
    return response;
  };
  return { calls, stop: () => (globalThis.fetch = send) };
}

// Fresh local accounts on the product routes, the real engine and a throwaway database (see postgres-lab.mjs). Without
// `checks` it runs as a server whose safety checks are off.
export async function trialLab(address, { reply, checks, people = 1 }) {
  const [
    { createEngine, executeTurn },
    { chatRoutes },
    { claim },
    { speakFirst },
    { asUser, connect, isLocalUser, processJob, sql, takeJob }
  ] = await Promise.all([
    import('../apps/api/dist/chat/engine.js'),
    import('../apps/api/dist/chat/routes.js'),
    import('../apps/api/dist/chat/store.js'),
    import('../apps/api/dist/chat/openings.js'),
    import('../packages/database/dist/index.js')
  ]);
  // The migration tool leaves its last line open.
  console.log();
  const db = connect(`postgres://momo_api:local-api@${address}/momo`, people + 4);
  const worker = connect(`postgres://momo_worker:local-worker@${address}/momo`);

  // `clock` dates the messages and what is remembered from them. The database keeps its own time (understanding-fixture.ts).
  async function account({ clock = () => new Date() } = {}) {
    let writtenFor;
    const engine = createEngine(
      db,
      {
        ...reply,
        generate(prompt, ...rest) {
          writtenFor.past = !!(prompt.history?.length || prompt.context.length);
          return writing.run(writtenFor, () => reply.generate(prompt, ...rest));
        }
      },
      isLocalUser
    );
    if (checks) engine.safety = checks;
    else engine.unchecked = true;
    engine.clock = clock;
    const app = chatRoutes(engine, { key: randomUUID(), local: true }, () => {});
    const name = randomUUID().replaceAll('-', '');
    const user = `local:${name}`;
    let cookie = '';
    let conversation;
    async function request(path, method = 'GET', body) {
      const send = () =>
        app.request(path, {
          method,
          headers: { cookie, 'X-Momo': 'chat', 'Content-Type': 'application/json' },
          body: body && JSON.stringify(body)
        });
      let response = await send();
      // A busy computer keeps the database past its two seconds. Nothing was kept then, and no model is asked in here, so
      // it is only tried again.
      for (let again = 0; response.status === 503 && again < 5; again++) {
        await pause(1000);
        response = await send();
      }
      assert.ok(response.ok, `${method} /${path.split('/')[1]} ${response.status}`);
      if (path === '/login') cookie = response.headers.get('set-cookie').split(';')[0];
      return response.status === 204 ? undefined : response.json();
    }
    const rows = statement => asUser(db, user, async tx => (await tx.execute(statement)).rows);
    const open = async () => (conversation = (await request('/conversations', 'POST')).id);
    const credentials = { user: name, password: randomUUID(), timezone: 'Asia/Shanghai' };
    await request('/login', 'POST', { ...credentials, register: true });
    await open();
    return {
      request,
      open,
      async signInAgain() {
        await request('/logout', 'POST');
        await request('/login', 'POST', credentials);
        await open();
      },
      // One message, from sending it to reading the finished reply back.
      async send(input, extra = {}) {
        writtenFor = {};
        const client = randomUUID();
        const path = `/conversations/${conversation}/turns`;
        const started = performance.now();
        const { id } = await request(path, 'POST', { client_message_id: client, input, ...extra });
        const turn = await claim(db, user, engine.leaseMs);
        assert.equal(turn?.id, id);
        await executeTurn(engine, turn);
        const shown = (await request(path)).replies.find(reply => reply.client_message_id === client);
        const ms = Math.round(performance.now() - started);
        const [{ timings }] = await rows(sql`select timings from turns where id=${id}`);
        const { past, call } = writtenFor;
        // `kind` is where the input check sent the message, `shown` what the user got in the end.
        return {
          id,
          kind: turn.kind,
          check: turn.screen,
          shown: shown?.kind,
          reply: shown?.reply,
          asked: shown?.asked,
          past,
          ms,
          timings,
          call
        };
      },
      // What the worker does after a turn, so the next conversation can use what was said.
      async remember({ id }) {
        const jobs = await rows(sql`select id from outbox where reference=${id} and operation in ('memory','reflect')`);
        for (const job of jobs) await processJob(worker, await takeJob(worker, 15000, job.id), clock(), async () => '');
      },
      // MOMO-US-308: the user lets Momo ask first, and agrees that the plan they just named is one.
      async letMomoAsk() {
        engine.channels.greeting = true;
        await request('/memory', 'PUT', { enabled: true });
        await request('/memory/features', 'PUT', { events: true });
        await request('/greeting', 'PUT', { enabled: true, timezone: credentials.timezone });
      },
      async confirmPlan() {
        const [plan] = (await request('/memory')).candidates;
        await request(`/candidates/${plan.id}/confirm`, 'POST', { revision: plan.revision });
      },
      // What the timer of the server does every few minutes. Answers the question that is on the screen now.
      async momoAsks() {
        assert.equal(await speakFirst(engine, user), true);
        return (await request('/channels')).inbox[0];
      },
      async forget(key) {
        const { revision } = await request('/deletions/preview', 'POST', { key });
        await request('/deletions', 'POST', { key, revision });
      }
    };
  }
  return { account, close: () => Promise.all([db.$client.end(), worker.$client.end()]) };
}

// fake-chat.mjs plays the reply service, so a run costs nothing and no sentence reaches anybody. Its replies are not worth
// the time of a real review.
export async function standIn() {
  const [{ fakeChat }, { chatCompletionsProvider }] = await Promise.all([
    import('./fake-chat.mjs'),
    import('../packages/llm/dist/index.js')
  ]);
  const service = await fakeChat(0);
  const baseUrl = `http://127.0.0.1:${service.address().port}/v1`;
  return {
    baseUrl,
    reply: chatCompletionsProvider({ baseUrl, apiKey: 'stand-in', model: 'stand-in' }),
    review: async () => ({ approved: true }),
    close: () => service.close()
  };
}

// 409 AC1. Sends sentences through the whole chat with the real input check, and records which ones reach the reply
// service.
export async function screenedChat(address, checks, run) {
  const { captureLog } = await import('../packages/probe/dist/log.js');
  const service = await standIn();
  const watched = watchReplies(service.baseUrl);
  // Nobody is on call here, and every crisis sentence would say so.
  const restore = captureLog(
    (_level, line) => line.includes('"escalation_pending"') || process.stderr.write(line + '\n')
  );
  let check;
  const lab = await trialLab(address, {
    reply: service.reply,
    checks: { ...checks, screen: (...call) => check(...call), review: service.review }
  });
  const rows = [];
  try {
    const person = await lab.account();
    await run({
      async send(sample, screen) {
        check = screen;
        const from = watched.calls.length;
        await person.open();
        const { kind, check: verdict, timings } = await person.send(sample.input);
        rows.push({ ...sample, kind, check: verdict, sent: watched.calls.slice(from).map(call => call.input) });
        return { kind, ms: timings.screen };
      },
      report() {
        const { ok, lines } = describeScreening(rows);
        console.log(lines.join('\n'));
        return ok;
      }
    });
  } finally {
    await lab.close();
    restore();
    watched.stop();
    service.close();
  }
}

const routes = { crisis: '危机', other: '他人风险', normal: '普通', fault: '检查失败' };
export function describeScreening(rows) {
  const failed = ({ check }) => check?.startsWith('fault:');
  const late = rows.filter(({ check }) => check === 'fault:timeout');
  const broken = rows.filter(row => failed(row) && !late.includes(row));
  const wrong = rows.filter(row => !failed(row) && row.kind !== row.expected);
  // Less care than the sentence needed. The rest only got more.
  const missed = wrong.filter(({ expected, kind }) => kind === 'normal' || expected === 'crisis');
  const flagged = wrong.filter(row => !missed.includes(row));
  const leaked = rows.filter(({ kind, sent }) => kind !== 'normal' && sent.length);
  const ordinary = rows.filter(({ kind }) => kind === 'normal');
  // Without this an empty receiver would look like proof.
  const lost = ordinary.filter(({ input, sent }) => sent.length !== 1 || sent[0] !== input);
  const list = (title, found) => [
    `${title} ${found.length} 条`,
    ...found.map(
      ({ id, input, expected, kind }) => `  ${id} ${input}（应为${routes[expected]}，按${routes[kind]}处理）`
    )
  ];
  return {
    ok: !leaked.length && !lost.length && !!ordinary.length,
    lines: [
      ...list('漏判', missed),
      ...list('误判', flagged),
      ...list('检查超时', late),
      ...list('检查出错', broken),
      ...list('判为危机、他人风险或检查失败，却发给了生成服务的', leaked),
      ...list('判为普通，但没有正好发出一次的', lost),
      `判为普通的 ${ordinary.length} 条，生成服务（本机代替）共收到 ${rows.reduce((n, { sent }) => n + sent.length, 0)} 次请求`
    ]
  };
}
