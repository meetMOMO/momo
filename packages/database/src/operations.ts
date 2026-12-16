import { sql } from 'drizzle-orm';
import type { Database } from './index.js';
export interface QueueHealth {
  waiting: number;
  oldest: number;
  failed: number;
  external: number;
  online: number;
  corrections: number;
  unknown: number;
  escalations: number;
}
export async function queueHealth(db: Database) {
  const [row] = (await db.execute<{ stats: QueueHealth }>(sql`select queue_health() as stats`)).rows;
  return row!.stats;
}
export function alerts(stats: QueueHealth) {
  const result = ['failed', 'external', 'online', 'corrections', 'unknown', 'escalations'].filter(
    k => stats[k as keyof QueueHealth] > 0
  );
  if (stats.waiting >= 5 && stats.oldest >= 3) result.push('backlog');
  return result;
}
export function monitor(db: Database) {
  let previous = '',
    next = 0,
    maintenance = 0;
  return async () => {
    const now = Date.now();
    if (now < next) return;
    if (now >= maintenance) {
      await db.execute(sql`select maintain_retention()`);
      maintenance = now + 60_000;
    }
    const stats = await queueHealth(db);
    const active = alerts(stats).join(',');
    if (previous !== active) {
      console.warn(JSON.stringify({ event: 'queue_health', active, stats }));
      previous = active;
    }
    next = now + 1000;
  };
}
