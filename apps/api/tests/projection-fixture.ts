import { randomUUID } from 'node:crypto';
import { asUser, buildProjection, connect, processJob, projectionCurrent, sql, takeJob } from '@meetmomo/momo-database';
import { fixture } from './fixture.ts';

export async function setup(t?, urls?: { api: string; worker: string }) {
  const f = await fixture(t, { url: urls?.api });
  const { a, b, engine, db } = f;
  const worker = connect(urls?.worker ?? process.env.TEST_WORKER_URL);
  t.after(() => worker.$client.end());
  const clock = new Date('2026-12-17T02:00:00Z');
  engine.clock = () => new Date(clock);
  for (const actor of [a, b]) {
    await actor.query(sql`update accounts set timezone='Asia/Shanghai'`);
    await actor.request('/memory', 'PUT', { enabled: true });
  }
  async function record(input?, actor = a) {
    await actor.send(input, randomUUID());
    const turn = await actor.run();
    for (const { id } of await actor.query(sql`select id from outbox where reference=${turn.id} and state='queued'`))
      await processJob(
        worker,
        await takeJob(worker, 3000, id),
        clock,
        async () => '',
        urls ? { extract: async clauses => clauses } : undefined
      );
    return turn;
  }
  const project = (actor = a) =>
    asUser(db, actor.user, async tx => {
      const [account] = (await tx.execute<any>(sql`select * from accounts`)).rows;
      return { tx, account, projection: await buildProjection(tx, account, clock) };
    }).then(r => r.projection);
  const current = (version?, actor = a) =>
    asUser(db, actor.user, async tx => {
      const [account] = (await tx.execute<any>(sql`select * from accounts`)).rows;
      return projectionCurrent(tx, account, version, clock);
    });
  return { ...f, worker, clock, record, project, current };
}
