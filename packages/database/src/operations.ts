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
  const rate = Number(env.MOMO_SCREEN_TIMEOUT_RATE);
  const minimum = Number(env.MOMO_SCREEN_ALERT_MINIMUM);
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
export interface IntentHealth {
  total: number;
  rule: number;
  model: number;
  fallback: number;
  timeout: number;
  error: number;
  invalid: number;
  p95Ms: number;
  labels: Record<string, number>;
}
// Provisional (MOMO-US-009): a model fault costs only the intent hint, so the limit is looser than screening.
export const intentLimits = { windowSeconds: 900, minimum: 20, faultRate: 0.05, p95Ms: 300 };
// The latency limit belongs to the deployment hardware (D-08). A developer machine sets its own.
export function intentLimitsFrom(env: NodeJS.ProcessEnv = process.env) {
  const p95Ms = Number(env.MOMO_INTENT_P95_MS);
  return { ...intentLimits, ...(Number.isSafeInteger(p95Ms) && p95Ms > 0 ? { p95Ms } : {}) };
}
export async function intentHealth(db: Database, windowSeconds = intentLimits.windowSeconds) {
  const [row] = (await db.execute<{ stats: IntentHealth }>(sql`select intent_health(${windowSeconds}) as stats`)).rows;
  return row!.stats;
}
export function intentAlerts(stats: IntentHealth, limits = intentLimits) {
  const result: string[] = [];
  const modelled = stats.model + stats.fallback + stats.timeout + stats.error + stats.invalid;
  if (modelled >= limits.minimum && (stats.timeout + stats.error + stats.invalid) / modelled > limits.faultRate)
    result.push('intent_faults');
  if (modelled >= limits.minimum && stats.p95Ms > limits.p95Ms) result.push('intent_latency');
  return result;
}
export function monitor(db: Database, limits = limitsFrom()) {
  let previous = '',
    next = 0,
    maintenance = 0,
    screened = 0,
    screening: string[] = [],
    screenStats: ScreeningHealth | undefined,
    intent: string[] = [],
    intentStats: IntentHealth | undefined;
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
      intentStats = await intentHealth(db);
      intent = intentAlerts(intentStats, intentLimitsFrom());
      screened = now + 10_000;
    }
    const stats = await queueHealth(db);
    const active = [...alerts(stats), ...screening, ...intent].join(',');
    if (previous !== active) {
      console.warn(
        JSON.stringify({ event: 'queue_health', active, stats, screening: screenStats, intent: intentStats })
      );
      previous = active;
    }
    next = now + 1000;
  };
}
