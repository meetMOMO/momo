// Only used by the opt-in, disposable database trial. The candidate SDK has no access to this process.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Prompt } from '@meetmomo/momo-core';
import { asUser, connect, isLocalUser, processJob, sql, takeJob } from '@meetmomo/momo-database';
import { createOllamaProvider } from '@meetmomo/momo-llm';
import { chatRoutes } from '../dist/chat/routes.js';
import { createEngine, executeTurn } from '../dist/chat/engine.js';
import { claim } from '../dist/chat/store.js';

export async function withProduct(
  address: string,
  calendar: { instant: string; zone: string },
  run: (request: typeof fetch, attempts: Record<string, number>, checked: () => number) => Promise<void>,
  observe: (prompt: Prompt) => () => void = () => () => {}
) {
  const db = connect('postgres://momo_api:local-api@' + address + '/momo');
  const worker = connect('postgres://momo_worker:local-worker@' + address + '/momo');
  const local = createOllamaProvider({ origin: 'http://127.0.0.1:11434' });
  const attempts = { screening: 0, generation: 0, review: 0 };
  const engine = createEngine(
    db,
    {
      ...local.provider,
      screen(...args) {
        attempts.screening++;
        return local.provider.screen(...args);
      },
      async generate(...args) {
        attempts.generation++;
        const received = observe(args[0]);
        const reply = await local.provider.generate(...args);
        received();
        return reply;
      },
      review(...args) {
        attempts.review++;
        return local.provider.review(...args);
      }
    },
    isLocalUser
  );
  const now = Date.parse(calendar.instant);
  let checked = 0;
  engine.clock = () => new Date(now);
  let registered: string;
  const app = chatRoutes(engine, { local: true, key: randomUUID() }, user => {
    registered = user;
  });
  try {
    assert.equal((await local.modelStatus()).state, 'ready');
    await run(
      async (url, options) => {
        const { pathname, search } = new URL(String(url));
        const response = await app.request(pathname + search, options);
        if (response.status === 202 && pathname.endsWith('/turns')) {
          const turn = await claim(db, registered, engine.leaseMs);
          assert.ok(turn);
          assert.ok(turn.message_at && +new Date(turn.message_at) === now);
          assert.equal(turn.received_timezone, calendar.zone);
          checked++;
          await executeTurn(engine, turn);
          const jobs = await asUser(
            db,
            registered,
            async tx =>
              (
                await tx.execute<{ id: string }>(
                  sql`select id from outbox where reference=${turn.id} and operation='memory'`
                )
              ).rows
          );
          for (const row of jobs) {
            const job = await takeJob(worker, 3000, row.id);
            assert.ok(job && (await processJob(worker, job, new Date(now), async () => '')));
          }
        }
        return response;
      },
      attempts,
      () => checked
    );
  } finally {
    await Promise.all([worker.$client.end(), db.$client.end()]);
  }
}
