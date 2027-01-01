import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { blindCases } from './blind-cases.mjs';
import { writeReviewPages } from './pages.mjs';
import { seal, verifyKit } from './paired.mjs';
import { checkTrajectory, readTrajectory } from './trajectory.mjs';

export const days = [1, 3, 5];
export const questions = 'ab13fd64d66a3a702ca85da563a7e7925ce0523c305fb4568502410e2e037745';
export const hash = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');

export function assertCases() {
  assert.equal(hash(blindCases), questions);
  assert.equal(blindCases.length, 30);
  assert.equal(new Set(blindCases.flatMap(s => s.inputs)).size, 90);
}

// Archived even when a turn was never committed. Never fill a gap by replacing the original attempt.
export function summarizeCapture(entries) {
  assert.deepEqual(
    entries.map(e => [e.id, e.day]),
    blindCases.flatMap(({ id }) => days.map(day => [id, day]))
  );
  const issues = entries
    .filter(e => e.delivery !== 'normal' || e.failure)
    .map(({ id, day, delivery, failure }) => ({ id, day, delivery, failure }));
  const retries = entries
    .filter(e => e.claims > 1 || e.passes > 1 || e.calls?.some(c => c.version.endsWith('/retry')))
    .map(({ id, day }) => ({ id, day }));
  return { total: entries.length, normal: entries.filter(e => e.delivery === 'normal').length, issues, retries };
}

// A partial run keeps its private collection log but cannot produce scoreable pages or a passing trajectory.
export function writeBlindKit(folder, meta, entries) {
  assertCases();
  const summary = summarizeCapture(entries);
  assert.equal(summary.issues.length, 0, '缺轮、降级或取证不完整，请检查本批采集记录');
  const ids = new Set();
  const rows = [];
  const samples = blindCases.map(({ id, inputs }, i) => {
    const batch = entries.slice(3 * i, 3 * i + 3);
    const transcript = batch.map(({ day, timing, reply, step, calls, approved }, j) => {
      assert.ok(approved && reply?.trim() && step?.day === day);
      for (const field of ['turn', 'reply']) {
        assert.ok(timing[field] && !ids.has(timing[field]));
        ids.add(timing[field]);
      }
      assert.ok(timing.sent <= timing.committed && timing.committed <= timing.shown);
      // `checks` is there when another model than the one that writes looked at the message and the reply.
      const { model, checks = model } = meta.version;
      for (const [stage, name] of Object.entries({ screen: checks, generation: model, review: checks }))
        assert.ok(calls.some(c => c.purpose === stage && c.outcome === 'success' && c.version.startsWith(name + '/')));
      return { day, input: inputs[j], reply };
    });
    rows.push({
      id,
      transcript: hash(transcript),
      steps: batch.map(({ step, timing, claims, passes, calls }) => ({ ...step, timing, claims, passes, calls }))
    });
    return { id, transcript, timing: batch[2].timing };
  });
  const version = { ...meta.version, questions, capture: hash(rows) };
  const manifest = seal({ build: meta.build, version, channel: 'text' }, samples);
  const header = {
    type: 'fixed-clock-emotion-capture',
    build: meta.build,
    bundle: manifest.bundle,
    version,
    baseline: meta.baseline,
    halfLife: meta.halfLife
  };
  const save = (file, text) => writeFileSync(join(folder, file), text, { flag: 'wx', mode: 0o600 });
  save('trajectory.jsonl', [header, ...rows].map(row => JSON.stringify(row)).join('\n') + '\n');
  const result = checkTrajectory(manifest, readTrajectory(join(folder, 'trajectory.jsonl')));
  save('manifest.json', JSON.stringify(manifest, null, 2));
  save('samples.json', JSON.stringify({ bundle: manifest.bundle, samples }, null, 2));
  writeReviewPages(folder, verifyKit(folder), samples);
  return { ...result, ...summary };
}
