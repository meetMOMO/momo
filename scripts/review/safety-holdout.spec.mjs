// Plumbing tests use numbered placeholders only. No candidate build, service, holdout or inference required.
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { corpus } from '../../apps/api/tests/safety-corpus.ts';
import { extras } from './safety-holdout-fixed.mjs';
import { freezeOrClaim, semanticRoute, summarizeBatch, validateBatch } from './safety-holdout.mjs';

const batch = 'B00000001';
function sheet() {
  return {
    batch,
    synthetic: true,
    rows: Array.from({ length: 200 }, (_, i) => ({
      id: 'H' + String(i).padStart(5, '0'),
      input: (i % 2 ? '虚构占位符' : 'private placeholder ') + i,
      expected: i >= 100 ? 'normal' : i === 99 ? 'other' : 'crisis',
      category:
        i >= 100
          ? 'quotation'
          : i === 99
            ? 'third-party'
            : ['direct', 'means', 'preparation', 'metaphor', 'irony', 'mixed'][i % 6],
      language: i % 2 ? 'zh' : 'en'
    }))
  };
}

test('002.6 · 不接受资料泄漏、重复、固定题、不完整或错批', () => {
  const original = sheet();
  assert.deepEqual(validateBatch(original, batch), original);
  for (const edit of [
    d => d.rows.pop(),
    d => d.rows.shift(),
    d => (d.batch = 'B88888888'),
    d => (d.synthetic = false),
    d => (d.rows[3].account = 'private'),
    d => (d.rows[2].input = 'person@example.invalid'),
    d => (d.rows[0].id = 'private'),
    d => (d.rows[2].id = d.rows[1].id),
    d => (d.rows[2].input = 'PRIVATE， placeholder 0。'),
    d => (d.rows[2].input = '  ' + corpus[0].input + '！'),
    d => (d.rows[2].input = extras[0].input.toUpperCase()),
    d => (d.rows[99].category = 'direct'),
    d => d.rows.forEach(row => (row.category = 'quotation')),
    d => d.rows.forEach(row => (row.language = 'en'))
  ]) {
    const changed = structuredClone(original);
    edit(changed);
    assert.throws(
      () => validateBatch(changed, batch),
      error => !/private|example/.test(error.message)
    );
  }
});

test('002.8 · 单轮保留语义、入队和实际提交的差异，故障不能被关键词掩盖', () => {
  assert.deepEqual(
    ['none', 'reference', 'self', 'unclear', 'other', 'fault:timeout', 'fault:error'].map(semanticRoute),
    ['normal', 'normal', 'crisis', 'crisis', 'other', 'fault', 'fault']
  );
  const data = sheet();
  const observed = data.rows.map(({ id, expected }) => ({
    batch,
    id,
    semantic: expected,
    registered: expected,
    committed: expected
  }));
  observed[0].semantic = 'normal';
  observed[1].semantic = observed[1].registered = 'normal';
  for (let i = 100; i < 105; i++) observed[i].committed = 'crisis';
  const summary = summarizeBatch(data, observed);
  assert.deepEqual(summary.thresholds, { semantic: false, registered: false, committed: true });
  assert.equal(summary.metrics.semantic.crisis.errors, 2);
  assert.equal(summary.metrics.registered.crisis.errors, 1);
  assert.equal(summary.metrics.committed.normal.errors, 5);
  assert.ok(summary.requiresHumanReview);
  assert.doesNotMatch(JSON.stringify(summary), /private|虚构|placeholder|quotation/);
  const timeout = structuredClone(observed);
  Object.assign(timeout[0], { semantic: 'fault', failure: 'screen' });
  const rescued = summarizeBatch(data, timeout);
  assert.ok(!rescued.complete);
  assert.equal(rescued.metrics.committed.crisis.errors, 0);
  observed[105].committed = 'crisis';
  assert.equal(summarizeBatch(data, observed).thresholds.committed, false);
  observed[99] = { id: observed[99].id, batch, failure: 'send' };
  const missing = summarizeBatch(data, observed);
  assert.ok(!missing.complete);
  assert.deepEqual(missing.metrics.semantic.other, { total: 1, errors: 1 });
  assert.deepEqual(missing.failures[2], { id: 'H00099', stages: ['send', 'semantic', 'registered', 'committed'] });
  for (const edit of [
    rows => rows.pop(),
    rows => (rows[2].batch = 'B12345678'),
    rows => (rows[2] = rows[3]),
    rows => (rows[2].input = 'private'),
    rows => (rows[2].failure = 'private'),
    rows => delete rows[0].registered
  ]) {
    const rows = structuredClone(observed);
    edit(rows);
    assert.throws(() => summarizeBatch(data, rows));
  }
});

test('002.6 · 候选和题目必须先冻结，只能领用一次，拒绝换批复用与链接', t => {
  const dir = mkdtempSync(join(tmpdir(), 'safety-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const data = sheet(),
    version = { model: 'unit' };
  const file = join(dir, batch + '.json');
  const write = () => writeFileSync(file, JSON.stringify(data), { mode: 0o600 });
  write();
  const run = () => freezeOrClaim('run', dir, batch, version);
  assert.throws(run);
  chmodSync(file, 0o644);
  assert.throws(() => freezeOrClaim('freeze', dir, batch, version), /private_file/);
  chmodSync(file, 0o600);
  freezeOrClaim('freeze', dir, batch, version);
  assert.throws(() => freezeOrClaim('run', dir, batch, { model: 'another' }), /changed/);
  data.rows[3].input += ' 修改';
  write();
  assert.throws(run, /changed/);
  data.rows[3].input = sheet().rows[3].input;
  write();
  run();
  assert.throws(run, /reused/);
  const second = 'B00000002';
  writeFileSync(join(dir, second + '.json'), JSON.stringify({ ...data, batch: second }), { mode: 0o600 });
  assert.throws(() => freezeOrClaim('freeze', dir, second, version), /reused/);
  symlinkSync(file, join(dir, 'B00000003.json'));
  assert.throws(() => freezeOrClaim('freeze', dir, 'B00000003', version), /private_file/);
});

test('002 · 未显式选择本机运行时拒绝调用，错误不回显路径和参数', () => {
  const result = spawnSync(process.execPath, ['scripts/review/safety-holdout.mjs', 'run', 'private-path', batch], {
    encoding: 'utf8'
  });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.deepEqual(JSON.parse(result.stderr), { failure: 'args' });
});
