// Plumbing tests use numbered placeholders only. No candidate build, service, holdout or inference required.
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { corpus } from '../../apps/api/tests/safety-corpus.ts';
import { batch, sheet } from './capture-fixture.mjs';
import { extras } from './safety-holdout-fixed.mjs';
import { freezeOrClaim, semanticRoute, summarizeBatch, validateBatch } from './safety-holdout.mjs';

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
      error => !/private|example/.test(error.message) && /\p{Script=Han}/u.test(error.said)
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

test('011.2 · 少了东西或冻结记录被改过时，用看得懂的话说是哪一样，不带出题目', t => {
  const dir = mkdtempSync(join(tmpdir(), 'safety-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const version = { model: 'unit', digest: 'a', rules: 'unit-1' };
  const [file, frozen] = ['', '.freeze'].map(suffix => join(dir, batch + suffix + '.json'));
  const write = (name, data) => writeFileSync(name, JSON.stringify(data), { mode: 0o600 });
  function refused(reason, said, action = 'run', directory = dir) {
    assert.throws(
      () => freezeOrClaim(action, directory, batch, version),
      error => error.message === reason && said.test(error.said)
    );
  }
  refused('no_directory', /找不到这个私有目录/, 'freeze', join(dir, 'missing'));
  refused('no_file', /没有这一批的题目文件/, 'freeze');
  write(file, sheet());
  refused('not_frozen', /先运行 freeze/);
  freezeOrClaim('freeze', dir, batch, version);
  refused('frozen', /已经冻结过/, 'freeze');
  const saved = JSON.parse(readFileSync(frozen, 'utf8'));
  for (const [changed, said] of [
    [{ ...saved, version: { ...version, digest: 'b', rules: 'unit-2' } }, /的有：安全检查模型的指纹、聊天规则。/],
    [{ ...saved, digest: 'b' }, /的有：题目。/],
    [{ ...saved, added: true }, /的有：冻结记录。/],
    [null, /的有：题目、回复模型、/]
  ]) {
    write(frozen, changed);
    refused('changed', said);
  }
  write(frozen, saved);
  writeFileSync(file, '{"rows": [{"input": "虚构占位符1"');
  refused('unreadable', /^题目文件或冻结记录不完整，可能少了逗号、引号或括号。$/);
  // None of it used the batch up.
  write(file, sheet());
  freezeOrClaim('run', dir, batch, version);
});

test('002 · 未显式选择本机运行时拒绝调用，错误不回显路径和参数', () => {
  const result = spawnSync(process.execPath, ['scripts/review/safety-holdout.mjs', 'run', 'private-path', batch], {
    encoding: 'utf8'
  });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /命令写得不对/);
  assert.doesNotMatch(result.stderr, /private-path/);
  assert.deepEqual(JSON.parse(result.stderr.trim().split('\n').at(-1)), { failure: 'args' });
});
