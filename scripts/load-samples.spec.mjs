import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cpuQuota, quotaSample, resourceSample } from './load-samples.mjs';

test('204.3 · 同配额默认值不变，允许单独调节后台配额并拒绝未校准的值', () => {
  assert.equal(cpuQuota({}), undefined);
  for (const base of ['0.5', '1']) {
    const env = { EMBER_LAB_CPUS: base };
    assert.deepEqual(cpuQuota(env), { api: Number(base), worker: Number(base) });
    for (const worker of ['0.5', '1'])
      assert.deepEqual(cpuQuota({ ...env, EMBER_LAB_WORKER_CPUS: worker }), {
        api: Number(base),
        worker: Number(worker)
      });
    for (const invalid of ['', '0', '2', '1.0'])
      assert.throws(() => cpuQuota({ ...env, EMBER_LAB_WORKER_CPUS: invalid }));
  }
  assert.throws(() => cpuQuota({ EMBER_LAB_WORKER_CPUS: '1' }));
});

test('204.3 · 容器顺序变化和单位换算不会混淆 API 与后台资源峰值', () => {
  const names = ['api', 'worker'];
  const out = 'worker 1.2% 1024KiB / 2GiB\napi 111.1% 1.5GiB / 2GiB';
  assert.deepEqual(resourceSample(out, names), [
    { cpu: 111.1, memoryMiB: 1536 },
    { cpu: 1.2, memoryMiB: 1 }
  ]);
  for (const bad of [
    out.replace('worker', 'api'),
    out.replace('1.5GiB', '--'),
    out.split('\n')[0],
    out.replace('1.2%', 'NaN%')
  ])
    assert.throws(() => resourceSample(bad, names));
});

test('204.3 · 用容器实际限额核对配置，计入限流与内存峰值，拒绝缺失计数和内存终止', () => {
  const output = `50000 100000
268435456
0
201326592
low 0
high 0
max 4
oom 0
oom_kill 0
nr_periods 54
nr_throttled 11
throttled_usec 203005`;
  assert.deepEqual(quotaSample(output, 0.5, 256), {
    cpus: 0.5,
    MiB: 256,
    peakMiB: 192,
    memoryLimitHits: 4,
    oomKills: 0,
    periods: 54,
    throttledPeriods: 11,
    throttledMs: 203.005
  });
  for (const bad of [
    output.replace('50000', 'max'),
    output.replace('268435456', '536870912'),
    output.replace('\n0\n', '\n268435456\n'),
    output.replace('oom_kill 0', 'oom_kill 1'),
    output.replace('nr_throttled 11', '')
  ])
    assert.throws(() => quotaSample(bad, 0.5, 256));
});
