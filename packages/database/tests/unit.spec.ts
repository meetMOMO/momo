import { expect, test } from 'vitest';
import { asUser, connect } from '../dist/index.js';

test('requires an explicit database connection', () => {
  expect(() => connect('')).toThrow('DATABASE_URL');
});

test('identity is set on the same transaction before business queries', async () => {
  const calls = [];
  const tx = { execute: async () => calls.push('identity') };
  // A stand-in for the drizzle database: only transaction() and execute() are used.
  const result = await asUser({ transaction: run => run(tx) } as any, 'synthetic-a', async current => {
    expect(current).toBe(tx);
    calls.push('query');
    return 42;
  });
  expect(result).toBe(42);
  expect(calls).toEqual(['identity', 'query']);
});

test('turn latency alerts only with enough committed turns over the limit', async () => {
  const { latencyAlerts, latencyLimits, latencyLimitsFrom } = await import('../dist/index.js');
  const stats = {
    count: 20,
    p50Ms: 1800,
    p95Ms: 5200,
    stagesP95: { screen: 0, queue: 0, context: 0, recall: 0, intent: 0, generation: 0, review: 0 }
  };
  expect(latencyAlerts(stats)).toEqual(['turn_latency']);
  expect(latencyAlerts({ ...stats, count: 19 })).toEqual([]);
  expect(latencyAlerts({ ...stats, p95Ms: 5000 })).toEqual([]);
  expect(latencyLimitsFrom({ MOMO_LATENCY_P95_MS: '30000' }).p95Ms).toBe(30000);
  expect(latencyLimitsFrom({ MOMO_LATENCY_P95_MS: 'fast' }).p95Ms).toBe(latencyLimits.p95Ms);
});
