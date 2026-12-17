import { receive } from './queue.js';
import { signedRehearsal } from '@meetMOMO/momo-admission';
import { setTimeout as delay } from 'node:timers/promises';
import { serve } from '@hono/node-server';
import { checkDatabase, connect, consume, monitor } from '@meetMOMO/momo-database';
import { health } from '@meetMOMO/momo-probe';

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
  const db = connect();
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
      return (await receive(db, admitted)) || probe;
    },
    controller.signal
  );
  await db.$client.end();
}
