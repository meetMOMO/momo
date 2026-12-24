import { setTimeout as delay } from 'node:timers/promises';
import { serve } from '@hono/node-server';
import { checkDatabase, completed, connect, enqueue } from '@meetmomo/momo-database';
import { health, probeApi, type Stage } from '@meetmomo/momo-probe';
import { orExit } from '@meetmomo/momo-probe/profile';
import { composeApi } from './compose.js';
import { loadConfig } from './config.js';
import { voiceSockets } from './voice/socket.js';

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
  const config = orExit(() => loadConfig(process.env));
  const db = connect(config.database.url, config.database.poolMax);
  const mock = config.mockOrigin;
  // A server has no simulated receiver to wait for and no synthetic request to run.
  const app = config.server
    ? health(async () => {
        await checkDatabase(db, 'api');
        await composed.ready();
      })
    : probeApi(
        async () => {
          await checkDatabase(db, 'api');
          const status = await fetch(new URL('/health/ready', mock), { signal: AbortSignal.timeout(1000) });
          if (!status.ok) throw new Error('mock unavailable');
        },
        () => runProbe(db, mock)
      );
  const composed: ReturnType<typeof composeApi> = composeApi(app, db, config);
  const server = serve({ fetch: app.fetch, websocket: { server: voiceSockets() }, ...config.listen });
  for (const signal of ['SIGTERM', 'SIGINT'])
    process.once(signal, async () => {
      server.close();
      if ('closeAllConnections' in server) server.closeAllConnections();
      await composed.stop();
      await db.$client.end();
    });
}
