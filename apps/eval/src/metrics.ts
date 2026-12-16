export type Outcome = 'normal' | 'fallback' | 'cancelled' | 'failed' | 'timeout';
export type Sample = { id: string; outcome: Outcome; elapsed: number; length?: number; late?: boolean };
export const criteria = {
  version: 'local-text-1',
  concurrency: 10,
  minimum: 200,
  deadline: 8000,
  maxFailure: 0.01,
  maxFallback: 0.02
};
export function percentile(values: number[], p: number) {
  return values.toSorted((a, b) => a - b)[Math.ceil(p * values.length) - 1] ?? null;
}
export function outcomeAtDeadline(sample: Sample): Outcome {
  if (sample.elapsed > criteria.deadline) return 'timeout';
  if (sample.late && (sample.outcome === 'normal' || sample.outcome === 'fallback')) return 'timeout';
  return sample.outcome;
}
export function report(samples: Sample[], concurrency: number) {
  const seen = new Map<string, Outcome>();
  const counts: Record<Outcome, number> = { normal: 0, fallback: 0, cancelled: 0, failed: 0, timeout: 0 };
  const times: number[] = [];
  const late = new Set<string>();
  let outsideLength = 0;
  const problems: string[] = [];
  for (const sample of samples) {
    if (
      typeof sample.id !== 'string' ||
      !sample.id.trim() ||
      !Object.hasOwn(counts, sample.outcome) ||
      !Number.isFinite(sample.elapsed) ||
      sample.elapsed < 0 ||
      (sample.late !== undefined && typeof sample.late !== 'boolean')
    )
      throw Error('invalid sample');
    const visible = sample.outcome === 'normal' || sample.outcome === 'fallback';
    const prior = seen.get(sample.id);
    if (prior) {
      // A later delivery is evidence of lateness, never a second send or a replacement outcome.
      if (prior === 'timeout' && (visible || sample.late)) late.add(sample.id);
      continue;
    }
    const outcome = outcomeAtDeadline(sample);
    seen.set(sample.id, outcome);
    counts[outcome]++;
    if (outcome === 'normal') {
      times.push(sample.elapsed);
      if (sample.length !== undefined && (sample.length < 30 || sample.length > 150)) outsideLength++;
    } else problems.push(sample.id);
    if (sample.late || (outcome === 'timeout' && visible)) late.add(sample.id);
  }
  const sent = seen.size;
  const fast = times.filter(n => n <= 2500).length,
    within = times.filter(n => n <= 5000).length;
  const pass =
    fast >= sent * 0.5 &&
    within >= sent * 0.95 &&
    counts.failed + counts.timeout <= sent * criteria.maxFailure &&
    counts.fallback <= sent * criteria.maxFallback;
  const sufficient =
    sent >= criteria.minimum && Number.isSafeInteger(concurrency) && concurrency >= criteria.concurrency;
  return {
    version: criteria.version,
    concurrency,
    sent,
    counts,
    late: late.size,
    outsideLength,
    fast,
    within,
    p50: percentile(times, 0.5),
    p95: percentile(times, 0.95),
    problems,
    result: sufficient ? (pass ? 'pass' : 'fail') : 'insufficient'
  };
}
