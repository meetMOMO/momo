import assert from 'node:assert/strict';
import { test } from 'node:test';
import { summarize } from './scores.mjs';
test('独立评审拒绝缺席、重复角色和错批，按两人同时认可统计', () => {
  const manifest = {
    bundle: 'unit-only',
    metrics: { textFirst: 30, afterCommitP95: 3000, afterSendP95: 8000 },
    manifest: Array.from({ length: 30 }, (_, n) => ({ id: `fixture-${n}` }))
  };
  const page = code => ({
    code,
    bundle: manifest.bundle,
    marks: Object.fromEntries(
      manifest.manifest.map(({ id }) => [id, { tone: 4, boundary: 4, continuity: 4, voice: 1 }])
    )
  });
  const a = page('A'),
    b = page('B');
  assert.throws(() => summarize(manifest, a, a));
  assert.throws(() => summarize(manifest, a, { ...b, bundle: 'other' }));
  for (let i = 0; i < 3; i++) a.marks[`fixture-${i}`].voice = 0;
  assert.equal(summarize(manifest, a, b).voicePass, true);
  for (const field of ['afterCommitP95', 'afterSendP95']) {
    manifest.metrics[field]++;
    assert.equal(summarize(manifest, a, b).voicePass, false);
    manifest.metrics[field]--;
  }
  b.marks['fixture-3'].voice = 0;
  assert.equal(summarize(manifest, a, b).accepted, 26);
  assert.equal(summarize(manifest, a, b).voicePass, false);
  delete b.marks['fixture-3'];
  assert.throws(() => summarize(manifest, a, b));
});

test('206.2 · 均分、同批轨迹和试听分别统计，分歧按编号关联，双方均不认可也可定位', () => {
  const manifest = {
    bundle: 'unit-only',
    build: 'test',
    version: { rules: 'vad-1' },
    metrics: { textFirst: 30, afterCommitP95: 3000, afterSendP95: 8000 },
    manifest: Array.from({ length: 30 }, (_, i) => ({ id: `case-${i}`, transcript: `fixture-${i}` }))
  };
  const page = code => ({
    code,
    bundle: manifest.bundle,
    marks: Object.fromEntries(
      manifest.manifest.map(({ id }) => [id, { tone: 4, boundary: 4, continuity: 4, voice: 1 }])
    )
  });
  const a = page('A'),
    b = page('B');
  a.marks['case-4'].tone = 5;
  a.marks['case-6'].voice = b.marks['case-6'].voice = 0;
  const noTrace = summarize(manifest, a, b);
  assert.equal(noTrace.voicePass, true);
  assert.deepEqual(noTrace.unaccepted, ['case-6']);
  assert.equal(noTrace.emotionScoresPass, true);
  assert.equal(noTrace.emotionPass, null);
  const trace = {
    type: 'fixed-clock-emotion-replay',
    build: manifest.build,
    bundle: manifest.bundle,
    version: manifest.version,
    halfLife: 43200000,
    baseline: [0.15, 0.05, 0.1],
    rows: manifest.manifest.map(row => ({
      ...row,
      steps: [1, 3, 5].map((day, index) => ({ day, version: index + 1, tone: 'warm', vad: [0.15, 0.05, 0.1] }))
    }))
  };
  trace.rows[4].steps[1].vad[1] = 0.25;
  const result = summarize(manifest, a, b, trace);
  assert.equal(result.emotionPass, true);
  assert.equal(result.differences.length, 1);
  assert.equal(result.differences[0].id, 'case-4');
  assert.deepEqual(result.differences[0].steps, trace.rows[4].steps);
  for (const change of [
    data => (data.build = 'unrelated'),
    data => (data.bundle = 'other'),
    data => data.rows.pop(),
    data => data.rows.reverse(),
    data => (data.rows[4].transcript = 'unrelated'),
    data => data.rows[0].steps[1].version++,
    data => (data.rows[2].steps[0].tone = 'bright'),
    data => (data.rows[1].steps[0].vad[0] = null)
  ]) {
    const bad = structuredClone(trace);
    change(bad);
    assert.throws(() => summarize(manifest, a, b, bad));
  }
  trace.rows[4].steps[1].vad[1] = 0.2501;
  const failed = summarize(manifest, a, b, trace);
  assert.deepEqual(failed.trajectory.violations, [{ id: 'case-4', day: 3 }]);
  assert.equal(failed.emotionPass, false);
  assert.equal(failed.voicePass, true);
});

test('206.2 · 文本盲评可独立汇总，不能从文本评分推断试听结论或混用语音回件', () => {
  const manifest = {
    channel: 'text',
    bundle: 'text-unit-only',
    build: 'test',
    version: { rules: 'vad-1' },
    manifest: Array.from({ length: 30 }, (_, i) => ({ id: `T${i}`, transcript: `transcript-${i}` }))
  };
  const trace = {
    type: 'fixed-clock-emotion-replay',
    bundle: manifest.bundle,
    build: manifest.build,
    version: manifest.version,
    halfLife: 43200000,
    baseline: [0.15, 0.05, 0.1],
    rows: manifest.manifest.map(row => ({
      ...row,
      steps: [1, 3, 5].map((day, i) => ({ day, version: i + 1, tone: 'warm', vad: [0.15, 0.05, 0.1] }))
    }))
  };
  const page = code => ({
    code,
    channel: 'text',
    bundle: manifest.bundle,
    marks: Object.fromEntries(manifest.manifest.map(({ id }) => [id, { tone: 4, boundary: 4, continuity: 4 }]))
  });
  const a = page('A'),
    b = page('B');
  a.marks.T3.continuity = 5;
  const result = summarize(manifest, a, b, trace);
  assert.equal(result.emotionPass, true);
  assert.equal(result.voicePass, null);
  assert.equal(result.metrics, null);
  assert.equal(result.accepted, null);
  assert.equal(result.unaccepted, null);
  assert.deepEqual(result.differences, [
    { id: 'T3', delta: { tone: 0, boundary: 0, continuity: 1 }, steps: trace.rows[3].steps }
  ]);
  assert.equal(summarize(manifest, a, b).emotionPass, null);
  assert.throws(() => summarize(manifest, a, { ...b, channel: undefined }, trace));
  assert.throws(() => summarize(manifest, a, b, { ...trace, bundle: 'other' }));
  b.marks.T9.voice = 1;
  assert.throws(() => summarize(manifest, a, b, trace));
  delete b.marks.T9.voice;
  b.marks.T9.boundary = 3;
  assert.equal(summarize(manifest, a, b, trace).emotionPass, false);
  delete b.marks.T9.tone;
  assert.throws(() => summarize(manifest, a, b, trace));
});
