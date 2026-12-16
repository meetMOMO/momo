import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

// Existing handoff runs use one limit for both roles. Override just the
// worker to compare the two roles without changing the shared services.
export function cpuQuota({ EMBER_LAB_CPUS: api, EMBER_LAB_WORKER_CPUS: worker = api }) {
  if (api === undefined && worker === undefined) return undefined;
  assert.ok(['0.5', '1'].includes(api), 'EMBER_LAB_CPUS must be 0.5 or 1');
  assert.ok(['0.5', '1'].includes(worker), 'EMBER_LAB_WORKER_CPUS must be 0.5 or 1');
  return { api: Number(api), worker: Number(worker) };
}

// A watcher reports an unavailable database without inventing a zero queue length.
export function queueSignals(id) {
  const { status, stdout, stderr } = spawnSync('docker', ['logs', id], { encoding: 'utf8' });
  assert.equal(status, 0);
  return (stdout + stderr)
    .split('\n')
    .filter(line => line.startsWith('{') && line.includes('queue_health'))
    .map(line => JSON.parse(line))
    .filter(row => row.event === 'queue_health')
    .map(({ active, stats }) => ({ active, waiting: stats?.waiting, oldest: stats?.oldest }));
}

// Docker does not guarantee that rows arrive in the order requested. Match by name.
export function resourceSample(output, names) {
  const byName = new Map();
  for (const line of output.trim().split('\n')) {
    const [name, cpu, usage] = line.trim().split(/\s+/);
    const memory = /^(\d+(?:\.\d+)?)(GiB|MiB|KiB|B)$/.exec(usage);
    assert.ok(memory && /^\d+(?:\.\d+)?%$/.test(cpu) && !byName.has(name), 'invalid container sample');
    const factor = { GiB: 1024, MiB: 1, KiB: 1 / 1024, B: 1 / 1048576 }[memory[2]];
    byName.set(name, { cpu: parseFloat(cpu), memoryMiB: Number(memory[1]) * factor });
  }
  assert.deepEqual(new Set(byName.keys()), new Set(names));
  return names.map(name => byName.get(name));
}

// Read cgroup v2 counters in the measured container. They include startup,
// probes and file cache, unlike the periodic Docker working-set samples.
export function quotaSample(output, cpus, MiB) {
  const [cpu, memory, swap, peak, ...counters] = output.trim().split('\n');
  const [quota, period] = cpu.split(' ').map(Number);
  const fields = Object.fromEntries(counters.map(line => line.split(' ')));
  const count = value => {
    assert.match(value, /^\d+$/, 'missing or invalid cgroup counter');
    return Number(value);
  };
  assert.equal(quota / period, cpus, 'CPU quota mismatch');
  assert.equal(count(memory), MiB * 1048576, 'memory limit mismatch');
  assert.equal(count(swap), 0, 'unexpected swap allowance');
  assert.equal(count(fields.oom_kill), 0, 'container OOM kill');
  return {
    cpus,
    MiB,
    peakMiB: Number((count(peak) / 1048576).toFixed(2)),
    memoryLimitHits: count(fields.max),
    oomKills: count(fields.oom_kill),
    periods: count(fields.nr_periods),
    throttledPeriods: count(fields.nr_throttled),
    throttledMs: count(fields.throttled_usec) / 1000
  };
}
