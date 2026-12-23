import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkBatch, checkRestart, checkStack } from './companion-process-restart.mjs';

function fixture() {
  const day = '2028-02-29';
  return {
    name: 'momo-010-color-11111111-1111-4111-8111-111111111111',
    image: 'sha256:' + 'a'.repeat(64),
    digest: '500a1f067a9f782620b40bee6f7b0c89e17ae61f686b92c24933e4ca4b2b8b41',
    day,
    firstStart: '2028-02-29T02:00:00Z',
    snapshot: { api: 'api-1', database: 'pg-1', created: '2028-02-29T01:59:00Z', started: '2028-02-29T02:02:00Z' },
    initial: { phase: 'initial', date: day, turns: 11, originalSource: 1, sameColor: true },
    restart: { phase: 'restart', date: day, turns: 12, originalSource: 1, sameColor: true }
  };
}

test('010.2 · 隔日启动仅接受上海自然日的次日，启动时刻须晚于上次', () => {
  const batch = fixture();
  const saved = batch.snapshot;
  const nextDay = '2028-03-01';
  checkBatch(batch, 'next', nextDay);
  for (const day of ['2028-02-28', '2028-02-29', '2028-03-02']) {
    assert.throws(() => checkBatch(batch, 'next', day), /下一个上海自然日/);
  }
  checkRestart(saved, { ...saved, started: '2028-02-29T16:00:00Z' }, nextDay);
  assert.throws(() => checkRestart(saved, { ...saved, started: '2028-02-29T15:59:59Z' }, nextDay));
  assert.throws(() => checkRestart(saved, saved, batch.day));
  assert.throws(() => checkRestart(saved, { ...saved, started: batch.firstStart }, batch.day));
});

test('010.2 · 拒绝非试验项目、调换构建或模型、首日缺轮及来源变化', () => {
  for (const mutate of [
    batch => (batch.name = 'momo'),
    batch => (batch.image = 'momo:dev'),
    batch => (batch.day = '2028-02-30'),
    batch => (batch.digest = 'b'.repeat(64)),
    batch => delete batch.initial,
    batch => (batch.restart.date = '2028-03-01'),
    batch => batch.initial.turns--,
    batch => (batch.restart.originalSource = 12),
    batch => (batch.restart.sameColor = false),
    batch => (batch.firstStart = batch.snapshot.started)
  ]) {
    const batch = fixture();
    mutate(batch);
    assert.throws(() => checkBatch(batch, 'next', '2028-03-01'));
  }
  assert.throws(() => checkBatch({ ...fixture(), name: 'momo' }, 'discard'));
});

test('010.2 · 更换容器或卷时禁止续跑和清理，失败后仍可清理原项目', () => {
  const { snapshot } = fixture();
  const restarted = { ...snapshot, started: '2028-03-01T04:10:00Z' };
  checkStack(snapshot, snapshot, 'next');
  checkStack(snapshot, restarted, 'discard');
  assert.throws(() => checkStack(snapshot, restarted, 'next'));
  for (const key of ['api', 'database', 'created']) {
    const changed = { ...restarted, [key]: 'different' };
    assert.throws(() => checkRestart(snapshot, changed, '2028-03-01'));
    for (const action of ['next', 'discard']) assert.throws(() => checkStack(snapshot, changed, action));
  }
});
