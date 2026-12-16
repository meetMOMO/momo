import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkResume, observationBuild, observationProject, observationReport } from './observation-report.mjs';
// Counter examples for the report parser only. Never use the observer's data file or write observation evidence.
const hour = 3600000;
const boot = { type: 'boot', time: 0 };
// UTC midnight is 08:00 in the isolated project's billing zone. The first 24h
// of observations span 16 charges on the first calendar day and 8 on the next.
function ledger(slot) {
  const days = new Map();
  for (let i = 0; i <= slot; i++) {
    const day = new Date((i + 8) * hour).toISOString().slice(0, 10);
    days.set(day, (days.get(day) ?? 0) + 3);
  }
  return Array.from(days, ([day, units]) => ({ day, units }));
}
const sample = slot => ({
  time: slot * hour + 500,
  slot,
  type: 'sample',
  build: 'unit-test',
  ok: true,
  counts: { events: slot + 1, completed: slot + 1, expired: slot === 8 ? 2 : 0, reclaimed: slot >= 25 ? 1 : 0 },
  costs: ledger(slot)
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
    [48, 24]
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

test('201.3 · 首次采样不计作一小时，满七天时缺少收尾记录仍不完整', () => {
  const records = [boot, sample(0), sample(1)];
  const current = observationReport(records, 1.5 * hour);
  assert.deepEqual(current.window, {
    asOf: '1970-01-01T01:30:00.000Z',
    elapsedSeconds: 5400,
    remainingSeconds: 599400,
    totalHours: 168,
    successfulSamples: 2,
    failedSamples: 0,
    missedSamples: 0
  });
  const delayed = observationReport(records, 170 * hour);
  assert.equal(delayed.window.remainingSeconds, 0);
  assert.equal(delayed.window.missedSamples, 166);
  assert.equal(delayed.complete, false);
});

test('201.3 · 当天计数清零后即使收盘回升也要记录异常', () => {
  const records = [boot, ...Array.from({ length: 168 }, (_, i) => sample(i)), { type: 'finished', time: 168 * hour }];
  records[3].counts.completed = 0;
  const report = observationReport(records, 168 * hour);
  assert.deepEqual(report.issues, [{ kind: 'counter reset', slot: 2 }]);
  assert.equal(report.complete, false);
});

test('201.3 · 跨预算日的账本缺行、重复和倒退不能用日末数据覆盖', () => {
  for (const [kind, mutate] of [
    ['missing billing day', row => row.costs.shift()],
    ['duplicate billing day', row => row.costs.push(row.costs[0])],
    ['billing counter reset', row => row.costs[0].units--]
  ]) {
    const records = [boot, ...Array.from({ length: 168 }, (_, i) => sample(i)), { type: 'finished', time: 168 * hour }];
    mutate(records[25]);
    const report = observationReport(records, 168 * hour);
    assert.equal(report.complete, false);
    assert.deepEqual(
      report.issues.map(r => [r.kind, r.slot]),
      [[kind, 24]]
    );
    assert.equal(report.days[1].costs, null);
    assert.deepEqual(report.days[2].costs, [
      { day: '1970-01-03', units: 48 },
      { day: '1970-01-04', units: 24 }
    ]);
  }
});

test('201.3 · 七天的调用全部记在首个预算日时不能判为完整', () => {
  const samples = Array.from({ length: 168 }, (_, slot) => ({
    ...sample(slot),
    costs: [{ day: '1970-01-01', units: 3 * (slot + 1) }]
  }));
  const end = 168 * hour;
  const report = observationReport([boot, ...samples, { type: 'finished', time: end }], end);
  assert.equal(report.complete, false);
  assert.deepEqual(report.issues[0], { kind: 'billing date mismatch', slot: 16 });
  assert.equal(report.days.at(-1).costs, null);
});

test('201.3 · 零点前的失败或漏采可留下费用，仍单列中断和零点后的新费用', () => {
  const prior = Array.from({ length: 15 }, (_, slot) => sample(slot));
  for (const gap of [[], [{ ...sample(15), ok: false, stage: 'settle' }]]) {
    const result = observationReport([boot, ...prior, ...gap, sample(16)], 17 * hour);
    assert.deepEqual(result.issues, []);
    assert.equal(result.window.failedSamples, gap.length);
    assert.equal(result.window.missedSamples, 1 - gap.length);
    assert.deepEqual(result.days[0].costs, [
      { day: '1970-01-01', units: 48 },
      { day: '1970-01-02', units: 3 }
    ]);
    assert.equal(result.complete, false);
  }
});

test('201.3 · 请求跨过预算日零点时允许分别计费，成功后沿用旧快照或多记到其他日期要标出', () => {
  const start = Date.parse('2026-12-31T15:59:59.800Z');
  const first = {
    ...sample(0),
    time: start + 500,
    costs: [
      { day: '2026-12-31', units: 2 },
      { day: '2027-01-01', units: 1 }
    ]
  };
  const run = costs =>
    observationReport(
      [{ ...boot, time: start }, first, { ...sample(1), time: start + hour + 500, costs }],
      start + 2 * hour
    );
  const settled = [first.costs[0], { day: '2027-01-01', units: 4 }];
  assert.deepEqual(run(settled).issues, []);
  for (const costs of [
    first.costs,
    [{ day: '2026-12-31', units: 3 }, settled[1]],
    [...settled, { day: '2027-01-02', units: 1 }]
  ])
    assert.deepEqual(run(costs).issues, [{ kind: 'billing date mismatch', slot: 1 }]);
});

test('201.3 · 不接受模糊结果和超过事件总数的完成数', () => {
  const report = observationReport(
    [boot, { ...sample(0), ok: 'true' }, { ...sample(1), counts: { ...sample(1).counts, completed: 3 } }],
    2 * hour
  );
  assert.deepEqual(
    report.issues.map(r => r.kind),
    ['invalid outcome', 'inconsistent event counts']
  );
  assert.deepEqual(report.days[0].missing, [0]);
});

test('201.3 · 原始项目与命名批次分开，只允许合法的独立项目后缀', () => {
  assert.equal(observationProject(), 'ember-observation');
  assert.equal(observationProject('rc-3'), 'ember-observation-rc-3');
  for (const name of ['', '../rc', 'apply/rc', '-q', 'Test', '1 2', 'a'.repeat(41)])
    assert.throws(() => observationProject(name), /批次名/);
});

test('201.3 · 续跑固定原镜像，只有全新未指定版本的批次才使用开发标签', () => {
  const build = `sha256:${'a'.repeat(64)}`;
  const prior = observationReport(
    [
      { ...boot, build },
      { ...sample(0), build }
    ],
    hour
  );
  assert.equal(observationBuild(), undefined);
  assert.equal(observationBuild(build), build);
  assert.equal(observationBuild(undefined, prior), build);
  assert.equal(observationBuild(build, prior), build);
  assert.throws(() => observationBuild(`sha256:${'b'.repeat(64)}`, prior), /构建/);
  assert.throws(() => observationBuild(undefined, { ...prior, finished: prior.end }), /结束/);
  assert.throws(() => observationBuild(undefined, { ...prior, issues: [{ kind: 'mixed builds' }] }), /构建/);
  for (const value of ['', 'aiao-ember:dev', 'sha256:abc', 'a'.repeat(64), null, [build]]) {
    assert.throws(() => observationBuild(value), /完整/);
    assert.throws(() => observationBuild(undefined, { ...prior, build: value }), /完整/);
  }
});

test('201.3 · 仅允许同构建续跑，跨构建重启或结束记录都不能合并作为连续七天', () => {
  const build = 'unit-test';
  const first = { ...boot, build };
  const report = observationReport([first, sample(0)], hour);
  assert.doesNotThrow(() => checkResume(report, build));
  assert.throws(() => checkResume(report, 'other'), /构建/);
  const end = hour * 168;
  const full = [first, ...Array.from({ length: 168 }, (_, i) => sample(i)), { type: 'finished', time: end, build }];
  assert.throws(() => checkResume(observationReport(full, end), build), /已经结束/);
  for (const index of [0, 72, full.length - 1]) {
    const mixed = observationReport(full.with(index, { ...full[index], build: 'different' }), end);
    assert.equal(mixed.complete, false);
    assert.equal(mixed.issues[0].kind, 'mixed builds');
    assert.throws(() => checkResume(mixed, mixed.build), /构建/);
  }
});

test('201.3 · 计数在日末回退时保留异常，不展示负事件数或依赖该基数的次日增量', () => {
  const records = [boot, ...Array.from({ length: 96 }, (_, i) => sample(i))];
  records[48].counts = { events: 1, completed: 1, reclaimed: 0, expired: 0 };
  const report = observationReport(records, 96 * hour);
  assert.deepEqual(report.issues, [{ kind: 'counter reset', slot: 47 }]);
  assert.equal(report.days[0].delta.events, 24);
  assert.equal(report.days[1].delta, null);
  assert.equal(report.days[2].delta, null);
  assert.equal(report.days[3].delta.events, 24);
  assert.equal(
    report.days[1].costs.reduce((sum, row) => sum + row.units, 0),
    72
  );
});

test('201.3 · 小时探测得到回复后仍有未完成事件，下次采样恢复后保留原时段', () => {
  const initial = sample(0);
  initial.counts.completed = 0;
  initial.status = { failed: 1, waiting: 0 };
  const report = observationReport([boot, initial, sample(1)], 2 * hour);
  assert.equal(report.window.successfulSamples, 2);
  assert.deepEqual(report.days[0].delta, { events: 2, completed: 2, reclaimed: 0 });
  assert.deepEqual(report.days[0].unsettled, [{ slot: 0, events: 1, completed: 0, failed: 1, waiting: 0 }]);
  assert.deepEqual(report.days[1].unsettled, []);
});

test('201.3 · 逐次区分失败重排与过期接管，按领取时刻而非下一个采样时刻归日', () => {
  const first = sample(0);
  const nextDay = sample(24);
  nextDay.counts.reclaimed = 1;
  nextDay.claims = {
    total: 3,
    entries: [
      { time: hour, kind: 'requeued' },
      { time: 24 * hour - 1, kind: 'expiredLease' },
      { time: 24 * hour, kind: 'expiredLease' }
    ]
  };
  const { days, claimHistory } = observationReport([boot, first, nextDay], 25 * hour);
  assert.equal(claimHistory.status, 'recorded');
  assert.deepEqual(days[0].repeatClaims, { expiredLease: 1, requeued: 1, unknown: 0 });
  assert.deepEqual(days[1].repeatClaims, { expiredLease: 1, requeued: 0, unknown: 0 });
  assert.equal(days[2].repeatClaims, null);
  assert.equal(days[1].delta, null);
  assert.equal(days[1].expiredPeak, 0);
});

test('201.3 · 采样完整性与领取明细分开，旧批次、缺行和未记录尾段不能报告零次接管', () => {
  const end = 168 * hour;
  const rows = [boot, ...Array.from({ length: 168 }, (_, i) => sample(i))];
  for (const row of rows.slice(1)) row.counts.reclaimed = 0;
  const finish = { type: 'finished', time: end };
  const old = observationReport([...rows, finish], end);
  assert.equal(old.complete, true);
  assert.equal(old.claimHistory.status, 'unavailable');
  assert.equal(old.days[0].repeatClaims, null);
  const entries = [{ time: end - 1, kind: 'expiredLease' }];
  const report = claims => observationReport([...rows, { ...finish, claims }], end);
  for (const invalid of [
    { total: 2, entries },
    { total: 1, entries: [] },
    { total: 1, entries: [{ time: -5, kind: 'expiredLease' }] },
    { total: 1, entries: [{ time: 0, kind: 'retry' }] }
  ]) {
    const result = report(invalid);
    assert.equal(result.complete, true);
    assert.equal(result.claimHistory.status, 'inconsistent');
    assert.equal(result.days[6].repeatClaims, null);
  }
  const result = report({ total: 1, entries });
  assert.equal(result.days[6].repeatClaims.expiredLease, 1);
  assert.deepEqual(result.days[0].repeatClaims, { expiredLease: 0, requeued: 0, unknown: 0 });
  assert.equal(result.claimHistory.through, new Date(end).toISOString());
  rows[168].counts.reclaimed = 1;
  assert.equal(report({ total: 0, entries: [] }).claimHistory.status, 'inconsistent');
  const stale = observationReport([boot, { ...sample(0), claims: { total: 0, entries: [] } }, sample(1)], hour * 2);
  assert.equal(stale.claimHistory.status, 'partial');
  assert.equal(stale.claimHistory.through, new Date(500).toISOString());
  assert.equal(stale.days[0].repeatClaims, null);
});

test('201.3 · 业务失败仍能报告领取，累计明细被改写时保留证据缺口', () => {
  const first = { ...sample(0), claims: { total: 1, entries: [{ time: 100, kind: 'requeued' }] } };
  const failed = {
    type: 'sample',
    slot: 1,
    time: hour + 200,
    ok: false,
    stage: 'settle',
    claims: { total: 2, entries: [...first.claims.entries, { time: hour, kind: 'expiredLease' }] }
  };
  const read = () => observationReport([boot, first, failed], hour * 2);
  assert.equal(read().window.failedSamples, 1);
  assert.deepEqual(read().days[0].repeatClaims, { expiredLease: 1, requeued: 1, unknown: 0 });
  failed.claims.entries[0] = { time: 100, kind: 'expiredLease' };
  assert.equal(read().claimHistory.status, 'inconsistent');
  failed.claims = null;
  assert.equal(read().claimHistory.status, 'partial');
  assert.equal(read().days[0].repeatClaims, null);
});
