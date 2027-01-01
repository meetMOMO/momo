import { sql } from 'drizzle-orm';
import type { Database } from './index.js';
import { errorCode, logger } from '@meetmomo/momo-probe/log';
export type QueueHealth = {
  waiting: number;
  oldest: number;
  failed: number;
  external: number;
  online: number;
  corrections: number;
  unknown: number;
  // Crisis cases that are still open after a minute and that nobody has taken, whether or not a notice arrived.
  escalations: number;
};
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
export type ScreeningHealth = {
  total: number;
  timeout: number;
  error: number;
  indeterminate: number;
  budget: number;
  // Checks an outside service refused because of the content itself (MOMO-US-408).
  blocked: number;
  keywordOnly: number;
  other: number;
  // In a row, up to now. None when the last check went well.
  failing: number;
};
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
// The timeout rate needs a minimum sample size, which a few people rarely reach. For them, a few in a row are enough
// (MOMO-US-412). The same goes for a check that cannot be reached, whose key is refused or whose service turns the text
// away: that never comes back by itself (MOMO-US-506).
const brokenChecks = 3;
export function screeningAlerts(stats: ScreeningHealth, limits = screeningLimits) {
  const often = stats.total >= limits.minimum && stats.timeout / stats.total > limits.timeoutRate;
  return [
    ...(often || Math.min(stats.timeout, stats.failing) >= brokenChecks ? ['screen_timeouts'] : []),
    ...(stats.error + (stats.blocked ?? 0) >= brokenChecks ? ['screen_errors'] : [])
  ];
}
export type IntentHealth = {
  total: number;
  rule: number;
  model: number;
  fallback: number;
  timeout: number;
  error: number;
  invalid: number;
  // Turns where an accepted rule overruled the model's label.
  conflict: number;
  p95Ms: number;
  labels: Record<string, number>;
};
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
export type LatencyHealth = {
  count: number;
  p50Ms: number;
  p95Ms: number;
  stagesP95: Record<'screen' | 'queue' | 'context' | 'recall' | 'intent' | 'generation' | 'review', number>;
};
// The release target (README §7): input check to complete reviewed text, P95 at most 5 s. Commit is the
// server-side end; delivery adds the SSE notice and the GET. A developer machine sets its own limit.
export const latencyLimits = { windowSeconds: 900, minimum: 20, p95Ms: 5000 };
export function latencyLimitsFrom(env: NodeJS.ProcessEnv = process.env) {
  const p95Ms = Number(env.MOMO_LATENCY_P95_MS);
  return { ...latencyLimits, ...(Number.isSafeInteger(p95Ms) && p95Ms > 0 ? { p95Ms } : {}) };
}
export async function latencyHealth(db: Database, windowSeconds = latencyLimits.windowSeconds) {
  const [row] = (await db.execute<{ stats: LatencyHealth }>(sql`select latency_health(${windowSeconds}) as stats`))
    .rows;
  return row!.stats;
}
export function latencyAlerts(stats: LatencyHealth, limits = latencyLimits) {
  return stats.count >= limits.minimum && stats.p95Ms > limits.p95Ms ? ['turn_latency'] : [];
}
// The steps of a chat that nothing above counts (MOMO-US-412): how often in a row each failed, per region and service. The
// API writes it down after every call. `indeterminate`: the service broke down halfway. `error`: it refused, as with a
// wrong key.
export const watchedSteps = ['generation', 'review', 'speech', 'transcription'] as const;
export type WatchedStep = (typeof watchedSteps)[number];
export type StepFault = 'unreachable' | 'timeout' | 'indeterminate' | 'error';
export type StepHealth = {
  step: WatchedStep;
  service: string;
  // Empty when the version before this wrote it.
  region: string;
  // Nothing was sent: the key does not open or the address is not allowed any more.
  closed: boolean;
  failures: number;
  fault: StepFault | null;
  since: string | null;
  at: string;
};
export const stepLimits = { windowSeconds: 900 };
// Messages that were accepted and have no reply yet, and for how many seconds the oldest has waited (MOMO-US-412). `lost`:
// those that an unexpected error ended in the last 15 minutes, while the person has had no other reply since.
export type Unanswered = { waiting: number; oldest: number; lost: number; lostOldest: number };
// Writing a reply and reviewing it may take a minute each. After that it is more than slow.
export const unansweredLimits = { oldestSeconds: 120 };
export const unansweredAlerts = ({ oldest, lost }: Unanswered) => [
  ...(oldest >= unansweredLimits.oldestSeconds ? ['unanswered'] : []),
  ...(lost ? ['lost'] : [])
];
// `used`: every service that does this step in this region now. Whatever else is written down for it is over.
export const noteStep = (
  db: Database,
  step: WatchedStep,
  service: string,
  fault?: StepFault,
  region = 'unknown',
  used = [service]
) =>
  db.execute(
    sql`select note_step(${step},${service},${fault ?? null},${region},array[${sql.join(
      used.map(name => sql`${name}`),
      sql`,`
    )}]::text[])`
  );
// Everything in use in this region that cannot be used. What is no longer in the list works again.
export const noteClosed = (
  db: Database,
  region: string,
  found: { step: WatchedStep; service: string; used: string[] }[]
) => db.execute(sql`select note_closed(${region},${JSON.stringify(found)})`);
// Failing now, and not only once. A failure from hours ago that nobody tried again says nothing about now. All regions use
// the same model of our own, and a success in one of them clears the others. So there the failures of all count together.
export const failingSteps = (steps: StepHealth[], now = Date.now(), windowSeconds = stepLimits.windowSeconds) =>
  steps.filter(row => {
    if (!row.failures) return false;
    const together =
      row.service === 'own'
        ? steps.filter(({ step, service, failures }) => step === row.step && service === 'own' && failures)
        : [row];
    const failures = together.reduce((sum, { failures }) => sum + failures, 0);
    const last = Math.max(...together.map(({ at }) => Date.parse(at)));
    return failures >= brokenChecks && now - last <= windowSeconds * 1000;
  });
export const stepAlerts = (steps: StepHealth[], now = Date.now()) => [
  ...new Set(failingSteps(steps, now).map(({ step }) => `step_${step}`))
];
export function monitor(db: Database, limits = limitsFrom()) {
  let previous = '',
    screening: string[] = [],
    screenStats: ScreeningHealth | undefined,
    intent: string[] = [],
    intentStats: IntentHealth | undefined,
    latency: string[] = [],
    latencyStats: LatencyHealth | undefined;
  // Each query has its own time, set before it runs. One that fails is written down, and neither the others nor the jobs
  // that come after this wait for it. At its time limit it takes seconds, so the jobs go first for a while before it is
  // tried again. If the database is gone, the jobs notice by themselves.
  const due: Record<string, number> = {};
  const every = async (ms: number, query: string, work: () => Promise<unknown>) => {
    const now = Date.now();
    if (now < (due[query] ?? 0)) return;
    due[query] = now + ms;
    try {
      await work();
    } catch (error) {
      due[query] = Date.now() + Math.max(ms, 30_000);
      logger.warn('monitor_failed', { query, error: errorCode((error as Error)?.cause ?? error) });
    }
  };
  return async () => {
    await every(60_000, 'retention', () => db.execute(sql`select maintain_retention()`));
    await every(10_000, 'screening', async () => {
      screenStats = await screeningHealth(db, limits.windowSeconds);
      screening = screeningAlerts(screenStats, limits);
    });
    await every(10_000, 'intent', async () => {
      intentStats = await intentHealth(db);
      intent = intentAlerts(intentStats, intentLimitsFrom());
    });
    await every(10_000, 'latency', async () => {
      const latencyLimit = latencyLimitsFrom();
      latencyStats = await latencyHealth(db, latencyLimit.windowSeconds);
      latency = latencyAlerts(latencyStats, latencyLimit);
    });
    await every(1000, 'queue', async () => {
      const stats = await queueHealth(db);
      const active = [...alerts(stats), ...screening, ...intent, ...latency].join(',');
      if (previous === active) return;
      logger.warn('queue_health', {
        active,
        stats,
        screening: screenStats,
        intent: intentStats,
        latency: latencyStats
      });
      previous = active;
    });
  };
}
