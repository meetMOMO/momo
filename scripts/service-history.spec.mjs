import assert from 'node:assert/strict';
import { test } from 'node:test';
import { serviceHistory, observedServices } from './service-history.mjs';
const minute = 60000;
const day = 24 * 60 * minute;
function snapshot(time, override = {}) {
  return {
    time,
    services: observedServices.map(service => ({
      service,
      id: service,
      status: 'running',
      image: 'a',
      startedAt: 0,
      automaticRestarts: 0,
      health: service === 'observer' ? 'none' : 'healthy',
      ...override[service]
    }))
  };
}
test('201.3 · 快照跨日保留重启、容器更换和健康恢复，不把采集器断连算作服务故障', () => {
  const initial = snapshot(day - minute);
  const changed = {
    worker: { startedAt: day, automaticRestarts: 1 },
    api: { id: 'api2', image: 'b', health: 'unhealthy' }
  };
  const report = serviceHistory(
    [
      initial,
      snapshot(day, changed),
      { time: day + minute, services: null },
      snapshot(day + 2 * minute, { ...changed, api: { ...changed.api, health: 'healthy' } })
    ],
    0,
    day + 2 * minute
  );
  assert.deepEqual(report.days[0].changes, []);
  assert.equal(report.days[0].gaps.length, 1);
  const today = report.days[1];
  assert.equal(today.failedInspections, 1);
  assert.deepEqual(today.unavailable, { api: 1 });
  assert.deepEqual(
    today.changes.map(({ service, kind }) => [service, kind]),
    [
      ['api', 'unhealthy'],
      ['api', 'recreated'],
      ['api', 'image changed'],
      ['worker', 'restarted'],
      ['api', 'healthy']
    ]
  );
  assert.equal(today.gaps.length, 0);
});
test('201.3 · 容器短暂丢失后仍与最后有效标识比对，跨日缺口按日截断', () => {
  const samples = [snapshot(0), snapshot(minute), snapshot(day + minute, { api: { id: 'api2' } })];
  samples[1].services = samples[1].services.filter(s => s.service !== 'api');
  const report = serviceHistory(samples, 0, day + minute);
  assert.deepEqual(report.days[0].unavailable, { api: 1 });
  assert.deepEqual(
    report.days[1].changes.map(r => r.kind),
    ['healthy', 'recreated']
  );
  assert.equal(report.days[0].gaps[0].to, report.days[1].gaps[0].from);
  assert.equal(report.days[2].gaps.length, 0);
  assert.throws(() => serviceHistory(samples.toReversed(), 0, day + minute));
  assert.throws(() => serviceHistory(samples, 0, day));
  assert.equal(serviceHistory([], 0, 8 * day).days.at(-1).gaps[0].to, new Date(7 * day).toISOString());
});

test('201.3 · 每日从首个快照核对实际服务镜像，数据库使用独立镜像', () => {
  const postgres = { image: 'db' };
  const wrong = { worker: { image: 'other' }, postgres };
  const result = serviceHistory(
    [snapshot(day - minute, wrong), snapshot(day, wrong), snapshot(day + minute, { postgres })],
    0,
    day + minute,
    'a'
  );
  assert.deepEqual(result.days[0].buildMismatches, { worker: 1 });
  assert.deepEqual(result.days[1].buildMismatches, { worker: 1 });
  assert.deepEqual(result.days[1].images.worker, ['other', 'a']);
  assert.deepEqual(result.days[1].images.postgres, ['db']);
  assert.deepEqual(result.days[2].images, {});
  assert.deepEqual(result.days[1].unavailable, {});
});

test('201.3 · 初次观测保留累计重启基数，跨检查和容器重建分别处理', () => {
  const api = (time, automaticRestarts, startedAt, id = 'api') =>
    snapshot(time, { api: { id, startedAt, automaticRestarts } });
  const history = serviceHistory(
    [
      api(minute, 1, 1000),
      { time: minute * 2, services: null },
      api(minute * 3, 4, 136000),
      api(minute * 4, 0, 136000),
      api(minute * 5, 0, 295000),
      api(minute * 6, 2, 348000, 'new-api')
    ],
    0,
    minute * 6,
    'a'
  );
  const changes = history.days[0].changes;
  assert.deepEqual(
    changes.map(row => [row.kind, row.previousRestarts, row.automaticRestarts, row.automaticDelta]),
    [
      ['restart baseline', null, 1, null],
      ['restarted', 1, 4, 3],
      ['restart counter reset', 4, 0, null],
      ['restarted', 0, 0, 0],
      ['recreated', null, 2, null]
    ]
  );
  assert.equal(changes[1].previousSnapshot, new Date(minute).toISOString());
  assert.equal(changes[1].startedAt, 136000);
});
