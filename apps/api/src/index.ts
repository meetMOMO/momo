import { setTimeout as delay } from 'node:timers/promises';
import { serve } from '@hono/node-server';
import { checkDatabase, completed, connect, enqueue } from '@aiao/ember-database';
import { probeApi, type Stage } from '@aiao/ember-probe';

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
  const server = serve({ fetch: app.fetch, port: 3000 });
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => server.close(() => void db.$client.end()));
}
