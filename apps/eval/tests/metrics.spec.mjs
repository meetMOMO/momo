import { test, expect } from 'vitest';
import { report } from '../dist/metrics.js';
test('201.4 · fast successes cannot hide 50 missing replies, or retries inflate the denominator', () => {
  const rows = Array.from({ length: 250 }, (_, index) => ({
    id: `T${index}`,
    elapsed: index < 200 ? 1000 : 9000,
    outcome: index === 249 ? 'normal' : index < 200 ? 'normal' : 'timeout'
  }));
  const stats = report([...rows, rows[0]], 10);
  expect(stats).toMatchObject({ sent: 250, within: 200, p95: 1000, late: 1, result: 'fail' });
  expect(stats.counts.timeout).toBe(50);
  expect(report(rows.slice(0, 199), 10).result).toBe('insufficient');
  expect(report(rows.slice(0, 200), 10).result).toBe('pass');
});
test('201.4 · outcomes cover exactly the submitted population', () => {
  const sample = ['normal', 'fallback', 'failed', 'cancelled', 'timeout'].map(outcome => ({
    id: outcome,
    outcome,
    elapsed: 100
  }));
  const r = report(sample, 10);
  expect(Object.values(r.counts)).toEqual([1, 1, 1, 1, 1]);
  expect(r.fast).toBe(1);
});
