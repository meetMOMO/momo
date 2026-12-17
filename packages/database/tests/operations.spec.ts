import { describe, expect, test } from 'vitest';
import { intentAlerts, intentLimitsFrom } from '../dist/index.js';

// Operational alerts over intent_health (MOMO-US-009). The aggregates come from the database.
describe('009 · 当轮意图告警', () => {
  test('故障率或延迟超限时告警，样本不足不告警', () => {
    const base = {
      total: 40,
      rule: 10,
      model: 25,
      fallback: 0,
      timeout: 0,
      error: 0,
      invalid: 0,
      conflict: 0,
      p95Ms: 120,
      labels: {}
    };
    expect(intentAlerts(base)).toEqual([]);
    expect(intentAlerts({ ...base, model: 20, timeout: 5 })).toEqual(['intent_faults']);
    expect(intentAlerts({ ...base, p95Ms: 900 })).toEqual(['intent_latency']);
    expect(intentAlerts({ ...base, model: 3, timeout: 3, p95Ms: 900 })).toEqual([]);
  });

  test('D-08 · 开发机可以单独设置延迟告警，非法值沿用部署限额', () => {
    const base = {
      total: 40,
      rule: 10,
      model: 25,
      fallback: 0,
      timeout: 0,
      error: 0,
      invalid: 0,
      conflict: 0,
      p95Ms: 1800,
      labels: {}
    };
    expect(intentAlerts(base, intentLimitsFrom({}))).toEqual(['intent_latency']);
    expect(intentAlerts(base, intentLimitsFrom({ MOMO_INTENT_P95_MS: '2500' }))).toEqual([]);
    expect(intentLimitsFrom({ MOMO_INTENT_P95_MS: 'fast' }).p95Ms).toBe(300);
  });
});
