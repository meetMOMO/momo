// Opt-in real-model text capture for 207. No pre-existing accounts and no fallback. `--ollama` is the regression on this
// machine. `--models=env` takes the models that will go live from the settings of MOMO-US-408, and is paid for.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { appendFileSync, globSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createEngine, executeTurn } from '../../apps/api/dist/chat/engine.js';
import { chatRoutes } from '../../apps/api/dist/chat/routes.js';
import { claim } from '../../apps/api/dist/chat/store.js';
import {
  baseline,
  halfLife,
  localPersona,
  reviewVerdict,
  screening,
  understandingRules,
  version
} from '../../packages/core/dist/index.js';
import { asUser, connect, isLocalUser, processJob, sql, takeJob } from '../../packages/database/dist/index.js';
import { chatCompletionsProvider } from '../../packages/llm/dist/index.js';
import {
  captureModels,
  mayPay,
  option,
  ownModel,
  priceOf,
  receipt,
  usesSettings,
  watchReplies
} from '../model-trial.mjs';
import { postgresLab } from '../postgres-lab.mjs';
import { root } from '../workspace.mjs';
import { blindCases } from './blind-cases.mjs';
import { assertCases, days, hash, questions, summarizeCapture, writeBlindKit } from './blind-pack.mjs';

const args = process.argv.slice(2);
const settings = usesSettings(args);
assert.ok(
  settings ? args.every(arg => /^--(?:models|price|pay)=/.test(arg)) : args.length === 1 && args[0] === '--ollama',
  'node scripts/review/blind-local.mjs --ollama | --models=env [--price=<输入>,<输出>] [--pay=<次数>]'
);
assertCases();
const screen = [screening.classifier, screening.keywords, screening.routes].join('/');
assert.equal(screen, 'semantic-5/keyword-6/route-2');
const { step, own, names, check } = await captureModels(settings);
await check();
// One reply for each message, and never sent again.
const requests = blindCases.length * days.length;
const price = step && priceOf(step, option(args, 'price'));
if (step) console.log(`安全检查用 ${own.model}，指纹 ${own.digest}。`);
if (step && !mayPay(args, { model: step.model, requests, price })) process.exit(2);
const checks = await ownModel(own);
const provider = step ? chatCompletionsProvider(step) : checks;

// Hash the compiled runtime actually loaded, the lockfile and migrations. A Git revision alone can
// name a different build when the local workspace has unpublished fixes.
function runtime() {
  const files = globSync(
    [
      'apps/api/dist/**/*.js',
      'packages/{admission,contract,core,database,llm,probe}/dist/**/*.js',
      'packages/database/drizzle/*.sql',
      'pnpm-lock.yaml'
    ],
    { cwd: root }
  ).sort();
  const h = createHash('sha256');
  for (const file of files)
    h.update(file)
      .update('\0')
      .update(readFileSync(join(root, file)))
      .update('\0');
  return 'sha256:' + h.digest('hex');
}
const meta = {
  build: runtime(),
  baseline,
  halfLife,
  version: {
    ...version,
    ...names,
    persona: localPersona(0),
    screening: screen,
    intent: understandingRules,
    questions
  }
};
const dest = join(root, '.review-kits');
mkdirSync(dest, { recursive: true });
const folder = mkdtempSync(join(dest, meta.build.slice(7, 19) + '-blind-'));
const write = (file, data) =>
  writeFileSync(join(folder, file), JSON.stringify(data, null, 2), { flag: 'wx', mode: 0o600 });
write('run.json', meta);
console.log(JSON.stringify({ folder, ...meta }));
const entries = [];
function save(entry) {
  entries.push(entry);
  appendFileSync(join(folder, 'collection.jsonl'), JSON.stringify(entry) + '\n', { mode: 0o600 });
  console.log(JSON.stringify({ id: entry.id, day: entry.day, delivery: entry.delivery, failure: entry.failure }));
}

async function collect(db, worker, { id, inputs }) {
  const name = randomUUID().replaceAll('-', '');
  const user = 'local:' + name;
  const query = stmt => asUser(db, user, async tx => (await tx.execute(stmt)).rows);
  const now = async () =>
    (await query(sql`select extract(epoch from clock_timestamp())::double precision*1000 as ms`))[0].ms;
  let approved, verdict, tone;
  const engine = createEngine(
    db,
    {
      ...provider,
      generate(prompt, ...args) {
        tone = prompt.tone;
        return provider.generate(prompt, ...args);
      }
    },
    isLocalUser
  );
  engine.safety = {
    ...checks,
    async review(draft, ...args) {
      const result = reviewVerdict(await checks.review(draft, ...args));
      verdict = result.approved ? 'approved' : result.reason;
      approved = result.approved ? hash(draft) : undefined;
      return result;
    }
  };
  const app = chatRoutes(engine, { key: randomUUID(), local: true }, () => {});
  let cookie = '';
  async function request(path, method = 'GET', body) {
    const response = await app.request(path, {
      method,
      headers: { cookie, 'X-Momo': 'chat', 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body)
    });
    if (!response.ok) throw Object.assign(new Error(), { status: response.status });
    if (path === '/login') cookie = response.headers.get('set-cookie').split(';')[0];
    return response.status === 204 ? undefined : response.json();
  }

  let conversation;
  let setup = 'login';
  try {
    const session = await request('/login', 'POST', {
      user: name,
      password: randomUUID(),
      register: true,
      timezone: 'Asia/Shanghai'
    });
    assert.ok(session.user === user);
    setup = 'channels';
    const channels = await request('/channels');
    const replyService = provider.external?.service;
    assert.deepEqual(channels.available, {
      greeting: false,
      speech: false,
      input: false,
      ...(replyService ? { replyService } : {})
    });
    assert.ok(!channels.greeting && !channels.speech && channels.timezone === 'Asia/Shanghai');
    setup = 'memory';
    await request('/memory', 'PUT', { enabled: true });
    setup = 'conversation';
    conversation = (await request('/conversations', 'POST')).id;
  } catch (error) {
    for (const day of days) save({ id, day, delivery: 'missing', failure: setup, status: error.status });
    return;
  }

  for (const [index, day] of days.entries()) {
    await check();
    const entry = { id, day, delivery: 'missing' };
    const clock = new Date(Date.UTC(2026, 11, day, 4));
    engine.clock = () => new Date(clock);
    const client = randomUUID();
    const input = inputs[index];
    approved = verdict = tone = undefined;
    let phase = 'conversation';
    try {
      if (day === 5) conversation = (await request('/conversations', 'POST')).id;
      const path = '/conversations/' + conversation + '/turns';
      phase = 'send';
      const sent = await now();
      const accepted = await request(path, 'POST', { client_message_id: client, input });
      phase = 'claim';
      const turn = await claim(db, user, engine.leaseMs);
      assert.ok(turn && turn.id === accepted.id && turn.conversation_id === conversation && turn.user_id === user);
      phase = 'run';
      await executeTurn(engine, turn);
      phase = 'history';
      const response = await request(path);
      const shown = await now();
      const visible = response.replies.find(r => r.client_message_id === client);
      const [stored] =
        await query(sql`select t.state,t.kind,t.input,t.reply,t.reply_id,t.claim_no,t.timings,t.screen_version,t.intent_version,
        t.policy,t.persona,t.reply_tone,t.message_at,t.external_target,extract(epoch from t.committed_at)::double precision*1000 as committed,
        e.version,e.rules,r.vad,r.updated_at from turns t
        left join emotion_changes e on e.turn_id=t.id and e.user_id=t.user_id
        left join relations r on r.user_id=e.user_id and r.rules=e.rules and r.version=e.version
        where t.id=${turn.id} and t.client_message_id=${client} and t.conversation_id=${conversation} and t.removed_at is null`);
      entry.calls = await query(sql`select purpose,version,outcome from call_attempts where operation in
        (${'screen/' + conversation + '/' + client},${turn.id + '/generation'},${turn.id + '/review'}) order by reserved_at,id`);
      Object.assign(entry, {
        kind: stored.kind,
        claims: stored.claim_no,
        passes: stored.timings?.attempts,
        review: verdict
      });
      if (!visible) throw new Error();
      phase = 'delivery';
      assert.ok(
        stored.state === 'committed' &&
          stored.external_target === (provider.external?.target ?? null) &&
          stored.input === input &&
          visible.input === input &&
          stored.reply_id === visible.reply_id &&
          stored.reply === visible.reply &&
          stored.kind === visible.kind
      );
      entry.timing = { turn: turn.id, reply: stored.reply_id, sent, committed: stored.committed, shown };
      if (stored.kind !== 'normal') {
        entry.delivery = 'degraded';
      } else {
        phase = 'review';
        assert.ok(approved && hash(visible.reply) === approved);
        Object.assign(entry, { delivery: 'normal', approved: true, reply: visible.reply });
        phase = 'trajectory';
        assert.ok(
          stored.policy === version.safety &&
            stored.persona === meta.version.persona &&
            stored.rules === version.rules &&
            stored.screen_version === screen &&
            stored.intent_version === understandingRules &&
            stored.reply_tone === tone &&
            +new Date(stored.updated_at) === +clock &&
            +new Date(stored.message_at) === +clock &&
            stored.version === index + 1
        );
        entry.step = { day, version: stored.version, vad: stored.vad, tone: stored.reply_tone };
      }
      phase = 'worker';
      const [event] = await query(sql`select id from outbox where reference=${turn.id} and operation='memory'`);
      if (event) assert.ok(await processJob(worker, await takeJob(worker, 15000, event.id), clock, async () => ''));
    } catch (error) {
      entry.failure = phase;
      entry.status = error.status;
    }
    save(entry);
  }
}

const watched = step && watchReplies(step.baseUrl, requests);
try {
  await postgresLab('blind', async ({ address }) => {
    const db = connect('postgres://momo_api:local-api@' + address + '/momo');
    const worker = connect('postgres://momo_worker:local-worker@' + address + '/momo');
    try {
      for (const scenario of blindCases) await collect(db, worker, scenario);
    } finally {
      await Promise.all([db.$client.end(), worker.$client.end()]);
    }
  });
} finally {
  watched?.stop();
  if (watched) console.log(receipt(step.model, watched.calls, price));
}
await check();
assert.equal(runtime(), meta.build, '候选构建在采集期间发生变化');
const summary = summarizeCapture(entries);
write('summary.json', summary);
const result = writeBlindKit(folder, meta, entries);
console.log(JSON.stringify({ folder, ...result }));
if (result.violations.length) process.exitCode = 1;
