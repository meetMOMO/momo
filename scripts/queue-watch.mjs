// Resident queue observer: keep it independent of consumers and their maintenance loop.
import { setTimeout as delay } from 'node:timers/promises';
import { alerts, connect, sql } from '../packages/database/dist/index.js';

const db = connect(undefined, 1);
let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, () => {
    stopping = true;
  });
let previous;
try {
  while (!stopping) {
    const started = Date.now();
    let active, stats;
    try {
      const row = (
        await db.execute(sql`select current_setting('transaction_read_only') as read_only, queue_health() as stats`)
      ).rows[0];
      if (row.read_only !== 'on') throw Error('read-only connection required');
      stats = row.stats;
      active = alerts(stats).join(',');
    } catch {
      active = 'unavailable';
    }
    if (active !== previous) {
      console.log(JSON.stringify({ event: 'queue_health', time: Date.now(), active, stats }));
      previous = active;
    }
    await delay(Math.max(50, 1000 - (Date.now() - started)));
  }
} finally {
  await db.$client.end();
}
