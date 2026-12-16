import { test } from 'node:test';
import assert from 'node:assert/strict';
import { observationReport } from './observation-report.mjs';
// Counter examples for the report parser only. Never use the observer's data file or write observation evidence.
const hour = 3600000;
const boot = { type: 'boot', time: 0 };
const sample = slot => ({
  time: slot * hour + 500,
  slot,
  type: 'sample',
  build: 'unit-test',
  ok: true,
  counts: { events: slot + 1, completed: slot + 1, expired: slot === 8 ? 2 : 0, reclaimed: slot >= 25 ? 1 : 0 },
  costs: [
    { day: '1970-01-01', units: Math.min(23, slot + 1) * 3 },
    ...(slot >= 23 ? [{ day: '1970-01-02', units: (slot - 22) * 3 }] : [])
  ]
});
test('201.3 · 区分未到时段、中断、重启和未完成的当天计数', () => {
  const report = observationReport(
    [boot, sample(0), { type: 'boot', time: 2 * hour }, { ...sample(2), ok: false, stage: 'login' }, sample(3)],
    4 * hour
  );
  const first = report.days[0];
  assert.deepEqual(first.missing, [1]);
  assert.equal(first.failures, 1);
  assert.equal(first.restarts.length, 1);
  assert.equal(first.errors[0].stage, 'login');
  assert.equal(first.delta.events, 4);
  assert.deepEqual(report.days[1].missing, []);
  assert.equal(report.days[1].delta, null);
  assert.equal(report.complete, false);
});
test('201.3 · 不允许缺口、重复或提前结案，逐日拆分事件与跨预算日费用', () => {
  const records = [boot, ...Array.from({ length: 168 }, (_, i) => sample(i))];
  const end = hour * 168;
  assert.equal(observationReport(records, end).complete, false);
  const full = [...records, { type: 'finished', time: end }];
  const report = observationReport(full, end);
  assert.equal(report.complete, true);
  assert.equal(report.days[0].expiredPeak, 2);
  assert.equal(report.days[1].delta.reclaimed, 1);
  assert.equal(report.days[1].delta.events, 24);
  assert.deepEqual(
    report.days[0].costs.map(c => c.units),
    [69, 3]
  );
  const missed = observationReport(
    full.filter(r => r.slot !== 23),
    end
  );
  assert.equal(missed.complete, false);
  assert.equal(missed.days[1].delta, null);
  assert.equal(observationReport([boot, sample(0), ...full.slice(1)], end).complete, false);
  assert.throws(() => observationReport(full, 20 * hour));
});
