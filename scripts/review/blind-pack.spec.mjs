import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { blindCases } from './blind-cases.mjs';
import { assertCases, days, summarizeCapture, writeBlindKit } from './blind-pack.mjs';
import { verifyKit } from './paired.mjs';
import { summarize } from './scores.mjs';
import { checkTrajectory, readTrajectory } from './trajectory.mjs';

function fixture(t) {
  const folder = mkdtempSync(join(tmpdir(), 'momo-207-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const meta = {
    build: 'sha256:' + 'd'.repeat(64),
    version: { model: 'unit', rules: 'vad-1', persona: 'persona', safety: 'safety', protocol: 'test' },
    baseline: [0.15, 0.05, 0.1],
    halfLife: 43200000
  };
  const entries = blindCases.flatMap(({ id }) =>
    days.map((day, i) => ({
      id,
      day,
      delivery: 'normal',
      claims: 1,
      passes: 1,
      approved: true,
      reply: '虚构回复 ' + day,
      step: { day, version: i + 1, tone: 'gentle', vad: meta.baseline },
      timing: { turn: randomUUID(), reply: randomUUID(), sent: 20, committed: 22, shown: 24 },
      calls: ['screen', 'generation', 'review'].map(purpose => ({
        purpose,
        outcome: 'success',
        version: 'unit/primary'
      }))
    }))
  );
  return { folder, meta, entries };
}

test('207.3 · 实测轨迹和可见回复同批，评审页面不带重试信息、语气、数值、构建或模型', t => {
  assertCases();
  const { folder, meta, entries } = fixture(t);
  entries[3].calls.push({ purpose: 'review', version: 'unit/retry', outcome: 'success' });
  entries[5].passes++;
  entries[5].claims++;
  const result = writeBlindKit(folder, meta, entries);
  assert.deepEqual(result.retries, [
    { id: 'R02', day: 1 },
    { id: 'R02', day: 5 }
  ]);
  assert.deepEqual(result.violations, []);
  const manifest = verifyKit(folder);
  const capture = readTrajectory(join(folder, 'trajectory.jsonl'));
  const pages = ['A', 'B'].map(code =>
    JSON.parse(readFileSync(join(folder, code + '.html'), 'utf8').match(/const pack = (.+);/)[1])
  );
  assert.deepEqual(pages[0].samples, pages[1].samples.toReversed());
  assert.equal(pages[0].samples.length, 30);
  for (const page of pages) {
    assert.equal(page.bundle, manifest.bundle);
    assert.deepEqual(Object.keys(page).sort(), ['bundle', 'channel', 'code', 'samples']);
    assert.equal(page.channel, 'text');
    for (const sample of page.samples) {
      assert.deepEqual(Object.keys(sample), ['id', 'transcript']);
      assert.deepEqual(
        sample.transcript.map(t => t.day),
        days
      );
      for (const row of sample.transcript) assert.deepEqual(Object.keys(row), ['day', 'input', 'reply']);
    }
    page.marks = Object.fromEntries(page.samples.map(s => [s.id, { tone: 4, boundary: 4, continuity: 4 }]));
  }
  assert.throws(() => summarize(manifest, ...pages), /同批实测轨迹/);
  assert.equal(summarize(manifest, ...pages, capture).emotionPass, true);
  for (const edit of [
    trace => (trace.type = 'fixed-clock-emotion-replay'),
    trace => (trace.rows[0].steps[0].tone = 'bright'),
    trace => (trace.rows[0].steps[0].vad[0] = 0),
    trace => trace.rows[0].steps[0].calls.pop(),
    trace => trace.rows.reverse()
  ]) {
    const changed = structuredClone(capture);
    edit(changed);
    assert.throws(() => checkTrajectory(manifest, changed));
    assert.throws(() => summarize(manifest, ...pages, changed));
  }
});

test('207.3 · 缺轮、降级、重复回复或未通过审核的批次不得生成评审页', t => {
  const { folder, meta, entries } = fixture(t);
  const partial = structuredClone(entries);
  partial[0].delivery = 'missing';
  partial[3].delivery = 'degraded';
  assert.equal(summarizeCapture(partial).issues.length, 2);
  assert.throws(() => writeBlindKit(folder, meta, partial));
  for (const edit of [
    rows => rows.pop(),
    rows => (rows[1].timing.reply = rows[0].timing.reply),
    rows => (rows[1].approved = false),
    rows => rows[1].calls.pop(),
    rows => (rows[1].step = null),
    rows => (rows[2].failure = 'history')
  ]) {
    const rows = structuredClone(entries);
    edit(rows);
    assert.throws(() => writeBlindKit(folder, meta, rows));
  }
  assert.deepEqual(readdirSync(folder), []);
});

test('207.3 · 回复和检查用两个模型时，各按自己的模型核对，检查用错模型就不生成评审页', t => {
  const { folder, meta, entries } = fixture(t);
  Object.assign(meta.version, { model: 'external/unit', checks: 'unit' });
  assert.throws(() => writeBlindKit(folder, meta, entries));
  for (const { calls } of entries)
    calls.find(({ purpose }) => purpose === 'generation').version = 'external/unit/primary';
  assert.deepEqual(writeBlindKit(folder, meta, entries).violations, []);
  assert.equal(verifyKit(folder).version.checks, 'unit');
});
