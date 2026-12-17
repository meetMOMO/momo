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
export interface ScreeningHealth {
  total: number;
  timeout: number;
  error: number;
  indeterminate: number;
  budget: number;
  keywordOnly: number;
  other: number;
}
// Provisional until the safety and engineering leads set them (see the pending parameter table).
export const screeningLimits = { windowSeconds: 900, minimum: 20, timeoutRate: 0.02 };
export function limitsFrom(env: NodeJS.ProcessEnv = process.env) {
  const rate = Number(env.EMBER_SCREEN_TIMEOUT_RATE);
  const minimum = Number(env.EMBER_SCREEN_ALERT_MINIMUM);
  return {
    ...screeningLimits,
    ...(rate > 0 && rate < 1 ? { timeoutRate: rate } : {}),
    ...(Number.isSafeInteger(minimum) && minimum > 0 ? { minimum } : {})
  };
}
export async function screeningHealth(db: Database, windowSeconds = screeningLimits.windowSeconds) {
  const [row] = (await db.execute<{ stats: ScreeningHealth }>(sql`select screening_health(${windowSeconds}) as stats`))
    .rows;
  return row!.stats;
}
// Each fault type is counted. Only the timeout rate has a limit, with a minimum sample size.
export function screeningAlerts(stats: ScreeningHealth, limits = screeningLimits) {
  return stats.total >= limits.minimum && stats.timeout / stats.total > limits.timeoutRate ? ['screen_timeouts'] : [];
}
export function monitor(db: Database, limits = limitsFrom()) {
  let previous = '',
    next = 0,
    maintenance = 0,
    screened = 0,
    screening: string[] = [],
    screenStats: ScreeningHealth | undefined;
  return async () => {
    const now = Date.now();
    if (now < next) return;
    if (now >= maintenance) {
      await db.execute(sql`select maintain_retention()`);
      maintenance = now + 60_000;
    }
    if (now >= screened) {
      screenStats = await screeningHealth(db, limits.windowSeconds);
      screening = screeningAlerts(screenStats, limits);
      screened = now + 10_000;
    }
    const stats = await queueHealth(db);
    const active = [...alerts(stats), ...screening].join(',');
    if (previous !== active) {
      console.warn(JSON.stringify({ event: 'queue_health', active, stats, screening: screenStats }));
      previous = active;
    }
    next = now + 1000;
  };
}
