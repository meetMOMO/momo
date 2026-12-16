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
export function report(samples: Sample[], concurrency: number) {
  const seen = new Set<string>();
  const counts: Record<Outcome, number> = { normal: 0, fallback: 0, cancelled: 0, failed: 0, timeout: 0 };
  const times: number[] = [];
  let late = 0,
    outsideLength = 0;
  const problems: string[] = [];
  for (const sample of samples) {
    if (seen.has(sample.id)) continue;
    seen.add(sample.id);
    if (!sample.id || !Object.hasOwn(counts, sample.outcome) || !Number.isFinite(sample.elapsed) || sample.elapsed < 0)
      throw Error('invalid sample');
    const outcome = sample.elapsed > criteria.deadline ? 'timeout' : sample.outcome;
    counts[outcome]++;
    if (outcome === 'normal') {
      times.push(sample.elapsed);
      if (sample.length !== undefined && (sample.length < 30 || sample.length > 150)) outsideLength++;
    } else problems.push(sample.id);
    if (sample.late || (outcome === 'timeout' && sample.outcome === 'normal')) late++;
  }
  const sent = seen.size;
  const fast = times.filter(n => n <= 2500).length,
    within = times.filter(n => n <= 5000).length;
  const pass =
    fast >= sent * 0.5 &&
    within >= sent * 0.95 &&
    counts.failed + counts.timeout <= sent * criteria.maxFailure &&
    counts.fallback <= sent * criteria.maxFallback;
  return {
    version: criteria.version,
    concurrency,
    sent,
    counts,
    late,
    outsideLength,
    fast,
    within,
    p50: percentile(times, 0.5),
    p95: percentile(times, 0.95),
    problems,
    result: sent < criteria.minimum || concurrency < criteria.concurrency ? 'insufficient' : pass ? 'pass' : 'fail'
  };
}
