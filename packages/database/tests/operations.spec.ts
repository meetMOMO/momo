import { afterEach, describe, expect, test, vi } from 'vitest';
import { captureLog } from '@meetmomo/momo-probe/log';
import { intentAlerts, intentLimitsFrom, monitor } from '../dist/index.js';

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

describe('506.1 · 后台任务定时取数', () => {
  let restore = () => {};
  afterEach(() => {
    restore();
    vi.useRealTimers();
  });
  const healthy = { waiting: 0, oldest: 0, failed: 0, external: 0, online: 0, corrections: 0, unknown: 0 };
  // A stand-in for the database: it notes which function was asked for and fails the ones it is told to.
  function watched(...broken: string[]) {
    vi.useFakeTimers({ now: 1_000_000 });
    const [asked, lines]: string[][] = [[], []];
    restore = captureLog((_, line) => lines.push(line));
    const db = {
      execute: async statement => {
        const name = /select (\w+)\(/.exec(statement.queryChunks[0].value[0])![1]!;
        asked.push(name);
        if (broken.includes(name))
          throw Object.assign(new Error('x'), { cause: Object.assign(new Error('y'), { code: '57014' }) });
        return { rows: [{ stats: { ...healthy, failed: 1 } }] };
      }
    };
    const round = monitor(db as any);
    return {
      asked,
      lines,
      // The jobs come after it in the worker's loop, so it must not throw.
      round: async () => {
        await round();
        return asked.splice(0);
      }
    };
  }
  const all = ['maintain_retention', 'screening_health', 'intent_health', 'latency_health', 'queue_health'];

  test('有的一直失败，同一轮里后面的照样取，并记下是哪一项', async () => {
    const { lines, round } = watched('maintain_retention', 'screening_health');
    expect(await round()).toEqual(all);
    expect(lines.map(line => JSON.parse(line)).map(({ event, query, error }) => [event, query, error])).toEqual([
      ['monitor_failed', 'retention', 'Error:57014'],
      ['monitor_failed', 'screening', 'Error:57014'],
      ['queue_health', undefined, undefined]
    ]);
    vi.advanceTimersByTime(1000);
    expect(await round()).toEqual(['queue_health']);
    vi.advanceTimersByTime(59_000);
    expect(await round()).toEqual(all);
  });

  test('每秒取的那一项一直失败，也不挡住后面的任务，过半分钟再试', async () => {
    const { lines, round } = watched('queue_health');
    expect(await round()).toEqual(all);
    expect(await round()).toEqual([]);
    vi.advanceTimersByTime(1000);
    expect(await round()).toEqual([]);
    vi.advanceTimersByTime(29_000);
    expect(await round()).toEqual(all.slice(1));
    expect(lines.map(line => JSON.parse(line).query)).toEqual(['queue', 'queue']);
  });

  test('都正常时，各项按自己的间隔取', async () => {
    const { round } = watched();
    expect(await round()).toEqual(all);
    expect(await round()).toEqual([]);
    vi.advanceTimersByTime(1000);
    expect(await round()).toEqual(['queue_health']);
    vi.advanceTimersByTime(9000);
    expect(await round()).toEqual(all.slice(1));
    vi.advanceTimersByTime(50_000);
    expect(await round()).toEqual(all);
  });
});
