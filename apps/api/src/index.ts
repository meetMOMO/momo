import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { loadPlan, signedRehearsal, syntheticRegions } from '@meetmomo/momo-admission';
import { webhook } from './chat/escalation.js';
import { lettaLocalBackend, replica } from './chat/replica.js';
import { greet } from './chat/greetings.js';
import { ollamaProvider, origin as ollamaOrigin } from './chat/ollama.js';
import { ollamaIntent } from './chat/intent.js';
import { openaiProvider } from './chat/openai.js';
import { chatRoutes } from './chat/routes.js';
import { createEngine, startRunner } from './chat/engine.js';
import { syntheticProvider } from './chat/policy.js';
import { setTimeout as delay } from 'node:timers/promises';
import { serve } from '@hono/node-server';
import { checkDatabase, completed, connect, enqueue, isLocalUser } from '@meetmomo/momo-database';
import { probeApi, type Stage } from '@meetmomo/momo-probe';

type Database = ReturnType<typeof connect>;
const account = 'synthetic-a';

export async function runProbe(db: Database, mock: URL): Promise<Stage> {
  let stage: Stage = 'generation';
  try {
    const draft = await fetch(new URL('/generate', mock), { method: 'POST', signal: AbortSignal.timeout(1500) });
    const text = await draft.text();
    if (!draft.ok || text !== 'pong') return stage;
    stage = 'review';
    const review = await fetch(new URL('/review', mock), {
      method: 'POST',
      body: text,
      signal: AbortSignal.timeout(1500)
    });
    if (!review.ok || (await review.text()) !== 'approved') return stage;

    stage = 'database';
    const id = crypto.randomUUID();
    await enqueue(db, account, id);
    for (let attempt = 0; attempt < 30; attempt++) {
      await delay(100);
      if (await completed(db, account, id)) return 'complete';
    }
    return 'worker';
  } catch {
    return stage;
  }
}

if (import.meta.main) {
  const db = connect();
  const mock = new URL(process.env.MOCK_ORIGIN ?? 'http://127.0.0.1:4312');
  const app = probeApi(
    async () => {
      await checkDatabase(db, 'api');
      const status = await fetch(new URL('/health/ready', mock), { signal: AbortSignal.timeout(1000) });
      if (!status.ok) throw new Error('mock unavailable');
    },
    () => runProbe(db, mock)
  );
  let schedule: NodeJS.Timeout | undefined;
  const runners: ReturnType<typeof startRunner>[] = [];
  if (process.env.MOMO_SYNTHETIC === 'true') {
    const users = new Map([
      ['synthetic-a', { password: 'local-a', region: syntheticRegions.get('synthetic-a')! }],
      ['synthetic-b', { password: 'local-b', region: syntheticRegions.get('synthetic-b')! }]
    ]);
    const evaluation = process.env.MOMO_EVALUATION;
    const count = evaluation === 'review' ? 30 : evaluation === 'isolated' ? 10 : 0;
    for (let i = 0; i < count; i++) users.set(`lab-${i}`, { password: `lab-only-${i}`, region: 'unknown' });
    const key = process.env.MOMO_SESSION_KEY ?? randomBytes(32).toString('hex');
    const admitted = signedRehearsal(process.env);
    const engine = createEngine(
      db,
      syntheticProvider(mock),
      user => users.has(user) && (!admitted || admitted().includes(user))
    );
    // The safety lead's plan is reread for every case. The rehearsal mounts it with other trust material.
    const trust = process.env.MOMO_ADMISSION_TRUST;
    const plan = process.env.MOMO_ONCALL_PLAN ?? (trust ? join(trust, 'oncall.json') : undefined);
    if (plan) engine.oncall = { plan: () => loadPlan(plan), deliver: webhook };
    engine.channels.speech = process.env.MOMO_SPEECH === 'synthetic';
    engine.channels.greeting = process.env.MOMO_GREETING === 'synthetic';
    if (engine.channels.greeting)
      schedule = setInterval(() => {
        for (const id of users.keys()) void greet(engine, id).catch(() => {});
      }, 30000);
    const runner = startRunner(engine, [...users.keys()]);
    runners.push(runner);
    app.route('/api/chat', chatRoutes(engine, { key, users }, runner.wake));
    if (process.env.MOMO_LOCAL_PROJECT === 'momo' && !admitted && evaluation === undefined) {
      const local = createEngine(db, ollamaProvider, isLocalUser);
      local.preferOpenai = process.env.MOMO_CHAT_PROVIDER === 'openai';
      // Off unless the operator names a local model that passed MOMO-US-209. Rules still label every turn.
      if (process.env.MOMO_INTENT_MODEL) {
        local.intent = ollamaIntent(ollamaOrigin, process.env.MOMO_INTENT_MODEL);
        // Accuracy first (D-08): a developer machine may need longer than the deployment budget.
        const timeout = Number(process.env.MOMO_INTENT_TIMEOUT_MS);
        if (Number.isSafeInteger(timeout) && timeout > 0) local.intentTimeoutMs = timeout;
      }
      // Off by default. Requires the Letta SDK and its local store; failures fall back to the local path.
      if (process.env.MOMO_COMPANION === 'letta') local.replica = replica(db, lettaLocalBackend(process.env));
      if (local.preferOpenai || (process.env.OPENAI_API_KEY && process.env.OPENAI_MODEL)) {
        try {
          local.openai = openaiProvider(process.env);
        } catch {
          console.warn('Invalid OpenAI configuration. Check the development API settings.');
        }
      }
      // Discover personal accounts only on successful login. No global account listing or RLS bypass.
      const active: string[] = [];
      const personal = startRunner(local, active);
      runners.push(personal);
      app.route(
        '/api/local',
        chatRoutes(local, { local: true, key: randomBytes(32).toString('hex') }, user => {
          if (!active.includes(user)) active.push(user);
          personal.wake(user);
        })
      );
    }
  }
  const server = serve({ fetch: app.fetch, port: 3000 });
  for (const signal of ['SIGTERM', 'SIGINT'])
    process.once(signal, async () => {
      clearInterval(schedule);
      server.close();
      if ('closeAllConnections' in server) server.closeAllConnections();
      await Promise.all(runners.map(runner => runner.stop()));
      await db.$client.end();
    });
}
