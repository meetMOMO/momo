import { receive } from './queue.js';
import { signedRehearsal } from '@meetmomo/momo-admission';
import { setTimeout as delay } from 'node:timers/promises';
import { serve } from '@hono/node-server';
import { checkDatabase, connect, consume, monitor } from '@meetmomo/momo-database';
import { health } from '@meetmomo/momo-probe';
import { admitModel, defaultModel, defaultOrigin, ollamaExtractor } from '@meetmomo/momo-llm';
import { logger } from '@meetmomo/momo-probe/log';
import { checkProfile, orExit, StartupError } from '@meetmomo/momo-probe/profile';

export async function poll(ready: () => Promise<void>, next: () => Promise<boolean>, signal: AbortSignal) {
  let connected = false;
  while (!signal.aborted) {
    try {
      if (!connected) await ready();
      connected = true;
      if (signal.aborted) break;
      if (!(await next())) await delay(250);
    } catch {
      connected = false;
      await delay(1000);
    }
  }
}

if (import.meta.main) {
  orExit(() => {
    const { problems } = checkProfile(process.env);
    if (problems.length) throw new StartupError(problems);
  });
  const admitted = signedRehearsal(process.env);
  const pool = Number(process.env.DATABASE_POOL_MAX);
  const db = connect(process.env.DATABASE_URL, Number.isSafeInteger(pool) && pool > 0 ? pool : 4);
  const cleanup = new URL('/cleanup', process.env.MOCK_ORIGIN ?? 'http://mock:3000');
  const ready = () => checkDatabase(db, 'worker');
  // Optional local extraction model for people and traits. Without it, only rule-based proposals are made. The
  // model is fixed by the operator; accuracy first (D-08), so a developer machine may allow a longer timeout.
  const model = process.env.MOMO_EXTRACT_MODEL?.trim();
  const chatModel = process.env.MOMO_OLLAMA_MODEL?.trim() || defaultModel;
  const timeout = Number(process.env.MOMO_EXTRACT_TIMEOUT_MS);
  const origin = process.env.MOMO_OLLAMA_ORIGIN?.trim() || defaultOrigin;
  // Only a fingerprint that passed MOMO-US-209, or a declared developer trial, proposes people and traits.
  const admission = model
    ? await admitModel('extraction', origin, model, { trial: process.env.MOMO_UNDERSTAND_TRIAL === 'true' })
    : undefined;
  if (model)
    logger[admission?.reason === 'approved' ? 'info' : 'warn']('extraction_model', {
      model,
      reason: admission!.reason,
      used: admission!.use
    });
  const understand =
    model && admission?.use
      ? {
          ...ollamaExtractor(
            origin,
            model,
            Number.isSafeInteger(timeout) && timeout > 0 && timeout <= 120000 ? timeout : undefined,
            chatModel
          ),
          yieldToChat: model === chatModel
        }
      : undefined;
  const inspectQueue = monitor(db);
  const controller = new AbortController();
  const server = serve({
    fetch: health(ready).fetch,
    hostname: process.env.LISTEN_HOST?.trim() || undefined,
    port: Number(process.env.PORT) || 3000
  });
  for (const signal of ['SIGTERM', 'SIGINT'])
    process.once(signal, () => {
      controller.abort();
      server.close();
    });
  await poll(
    ready,
    async () => {
      await inspectQueue();
      const probe = await consume(db);
      return (await receive(db, admitted, cleanup, understand)) || probe;
    },
    controller.signal
  );
  await db.$client.end();
}
