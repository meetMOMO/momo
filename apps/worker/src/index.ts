import { extractionSettings } from './extraction.js';
import { receive } from './queue.js';
import { signedRehearsal } from '@meetmomo/momo-admission';
import { setTimeout as delay } from 'node:timers/promises';
import { serve } from '@hono/node-server';
import { checkDatabase, connect, consume, monitor, reportSettings } from '@meetmomo/momo-database';
import { health } from '@meetmomo/momo-probe';
import { admitModel, ollamaExtractor } from '@meetmomo/momo-llm';
import { errorCode, logger } from '@meetmomo/momo-probe/log';
import { checkProfile, orExit, StartupError } from '@meetmomo/momo-probe/profile';

// The database's own code is on the cause: what a failed query throws has none.
const reason = (error: unknown) => errorCode((error as Error | undefined)?.cause ?? error);

export async function poll(ready: () => Promise<void>, next: () => Promise<boolean>, signal: AbortSignal) {
  let connected = false;
  let logged = { error: '', at: 0 };
  while (!signal.aborted) {
    try {
      if (!connected) await ready();
      connected = true;
      if (signal.aborted) break;
      if (!(await next())) await delay(250);
    } catch (failure) {
      connected = false;
      // It tries again every second. The log says why at once, and then once a minute for as long as it lasts.
      const error = reason(failure);
      if (error !== logged.error || Date.now() - logged.at >= 60_000) {
        logged = { error, at: Date.now() };
        logger.warn('worker_waiting', { error });
      }
      await delay(1000);
    }
  }
}

// Clearing old data and measuring the queue come before the jobs, and must not keep them waiting. A query at its time
// limit takes seconds, so after a failure the jobs go first for a while.
export function upkeep(inspect: () => Promise<void>, pauseMs = 30_000) {
  let next = 0;
  return async () => {
    if (Date.now() < next) return;
    try {
      await inspect();
    } catch (error) {
      next = Date.now() + pauseMs;
      logger.warn('upkeep_failed', { error: reason(error) });
    }
  };
}

if (import.meta.main) {
  let hosted = false;
  const extraction = orExit(() => {
    const profile = checkProfile(process.env);
    hosted = profile.server;
    const { problems, settings } = extractionSettings(process.env, profile.server);
    if (profile.problems.length || problems.length) throw new StartupError([...profile.problems, ...problems]);
    return settings;
  });
  const admitted = signedRehearsal(process.env);
  const pool = Number(process.env.DATABASE_POOL_MAX);
  const db = connect(process.env.DATABASE_URL, Number.isSafeInteger(pool) && pool > 0 ? pool : 4);
  const cleanup = new URL('/cleanup', process.env.MOCK_ORIGIN ?? 'http://mock:3000');
  const ready = () => checkDatabase(db, 'worker');
  // Only a fingerprint that passed MOMO-US-209, or a declared developer trial, proposes people and traits.
  const admission =
    extraction && (await admitModel('extraction', extraction.origin, extraction.model, { trial: extraction.trial }));
  if (extraction && admission)
    logger[admission.reason === 'approved' ? 'info' : 'warn']('extraction_model', {
      model: extraction.model,
      reason: admission.reason,
      used: admission.use
    });
  const understand =
    extraction && admission?.use
      ? {
          ...ollamaExtractor(
            extraction.origin,
            extraction.model,
            extraction.timeoutMs,
            extraction.chatModel,
            extraction.keepAlive
          ),
          yieldToChat: extraction.model === extraction.chatModel
        }
      : undefined;
  const inspectQueue = upkeep(monitor(db));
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
  // For the console, once per start (MOMO-US-507). No key gets here, and the address has no path.
  let reported = !hosted;
  const report = async () => {
    if (reported) return;
    reported = true;
    await reportSettings(db, {
      build: process.env.MOMO_BUILD?.trim() || null,
      steps: { extraction: extraction && understand ? { model: extraction.model, address: extraction.origin } : null },
      trial: extraction?.trial ?? false
    }).catch(error => logger.warn('settings_not_reported', { error: errorCode(error) }));
  };
  await poll(
    ready,
    async () => {
      await report();
      await inspectQueue();
      const probe = await consume(db);
      return (await receive(db, admitted, cleanup, understand)) || probe;
    },
    controller.signal
  );
  await db.$client.end();
}
