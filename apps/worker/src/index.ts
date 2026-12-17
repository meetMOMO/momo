import { receive } from './queue.js';
import { signedRehearsal } from '@meetmomo/momo-admission';
import { setTimeout as delay } from 'node:timers/promises';
import { serve } from '@hono/node-server';
import { checkDatabase, connect, consume, monitor } from '@meetmomo/momo-database';
import { health } from '@meetmomo/momo-probe';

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
  const admitted = signedRehearsal(process.env);
  const pool = Number(process.env.DATABASE_POOL_MAX);
  const db = connect(process.env.DATABASE_URL, Number.isSafeInteger(pool) && pool > 0 ? pool : 4);
  const cleanup = new URL('/cleanup', process.env.MOCK_ORIGIN ?? 'http://mock:3000');
  const ready = () => checkDatabase(db, 'worker');
  const inspectQueue = monitor(db);
  const controller = new AbortController();
  const server = serve({ fetch: health(ready).fetch, port: 3000 });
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
      return (await receive(db, admitted, cleanup)) || probe;
    },
    controller.signal
  );
  await db.$client.end();
}
