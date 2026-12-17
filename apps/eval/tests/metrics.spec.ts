import { test, expect } from 'vitest';
import { report as measure } from '../dist/metrics.js';
// Rows are built with plain strings; report() validates each outcome itself.
const report = (rows: any[], concurrency: number) => measure(rows, concurrency);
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

test('201.4 · 样本量足够时仍需有效并发数', () => {
  const rows = Array.from({ length: 200 }, (_, i) => ({ id: `C${i}`, outcome: 'normal', elapsed: 1000 }));
  for (const concurrency of [undefined, NaN, Infinity, 10.5, '10', 9])
    expect(report(rows, concurrency as any).result).toBe('insufficient');
  expect(report(rows, 10).result).toBe('pass');
});

test('201.4 · 迟到的普通与降级回复按唯一发送计数，保留原来超时结论与截止边界', () => {
  const rows = [
    { id: 'a', elapsed: 8000, outcome: 'timeout' },
    { id: 'a', elapsed: 8050, outcome: 'normal' },
    { id: 'a', elapsed: 8051, outcome: 'normal' },
    { id: 'b', elapsed: 8001, outcome: 'fallback' },
    { id: 'c', elapsed: 8000, outcome: 'normal' },
    { id: 'd', elapsed: 500, outcome: 'fallback' },
    { id: 'e', elapsed: 8000, outcome: 'timeout' },
    { id: 'e', elapsed: 8001, outcome: 'timeout', late: true },
    { id: 'f', elapsed: 400, outcome: 'failed' },
    { id: 'g', elapsed: 8000, outcome: 'timeout' }
  ];
  const summary = report(rows, 10);
  expect(summary).toMatchObject({
    sent: 7,
    counts: { normal: 1, fallback: 1, timeout: 4, cancelled: 0, failed: 1 },
    late: 3,
    p50: 8000,
    within: 0,
    problems: ['a', 'b', 'd', 'e', 'f', 'g']
  });
});

test('201.4 · 明确标记迟到的可见回复不能进入达标分子，重放已按时完成的轮次不影响原结果', () => {
  const rows = Array.from({ length: 200 }, (_, i) => ({ id: `L${i}`, elapsed: 1500, outcome: 'normal', late: i < 10 }));
  const result = report([...rows, { id: 'L11', elapsed: 8300, outcome: 'normal' }], 10);
  expect(result).toMatchObject({
    sent: 200,
    fast: 190,
    within: 190,
    late: 10,
    counts: { normal: 190, timeout: 10 },
    result: 'fail'
  });
});
