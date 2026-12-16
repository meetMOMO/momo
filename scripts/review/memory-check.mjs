import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { cases } from './memory-cases.mjs';
import { laboratory } from '../lab.mjs';

assert.equal(new Set(cases.map(s => s.id)).size, 100);
assert.equal(new Set(cases.map(s => JSON.stringify([s.initial, s.change]))).size, 100);
assert.ok(cases.every(s => s.previous !== s.current));
const sampleSet = createHash('sha256').update(JSON.stringify(cases)).digest('hex');
console.log(
  JSON.stringify({ sampleSet, total: cases.length, minimum: { current: 95, history: 90, isolated: 100, deleted: 100 } })
);
await laboratory(async ({ name, compose, docker }) => {
  const id = `${name}-memory`;
  const mounts = ['memory-cases.mjs', 'memory-replay.mjs'].flatMap(f => [
    '-v',
    `${join(import.meta.dirname, f)}:/ember/scripts/review/${f}:ro`
  ]);
  const { version, rows } = JSON.parse(
    compose(
      'run',
      '--no-deps',
      '--name',
      id,
      '-T',
      '-e',
      'EMBER_EVALUATION=isolated',
      '-e',
      'EMBER_GREETING=off',
      '-e',
      'EMBER_SPEECH=off',
      '-e',
      'TEST_WORKER_URL=postgres://ember_worker:local-worker@postgres/ember',
      ...mounts,
      'api',
      'node',
      'scripts/review/memory-replay.mjs'
    )
  );
  const build = docker(['inspect', '--format', '{{.Image}}', id]);
  assert.deepEqual(
    rows.map(r => [r.id, r.hours]),
    cases.map(r => [r.id, r.hours])
  );
  const fields = ['current', 'history', 'isolated', 'deleted'];
  const score = group => Object.fromEntries(fields.map(f => [f, group.filter(r => r[f] === true).length]));
  const groups = Object.fromEntries(
    [...new Set(cases.map(c => c.key))].map(key => [key, score(rows.filter(r => r.id.startsWith(key + '-')))])
  );
  const total = score(rows);
  const failures = rows.filter(r => r.failedStage || fields.some(f => !r[f]));
  console.log(JSON.stringify({ build, version, sampleSet, total, groups, failures }));
  assert.ok(total.current >= 95 && total.history >= 90 && total.isolated === 100 && total.deleted === 100);
});
