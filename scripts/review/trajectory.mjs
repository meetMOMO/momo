import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { laboratory } from '../lab.mjs';
import { verifyKit } from './paired.mjs';

// Check the persisted state against the frozen vad-1 limits independently of engine.advance.
export function checkTrajectory(manifest, report) {
  const captured = manifest.version.capture !== undefined;
  if (captured) {
    assert.equal(manifest.channel, 'text');
    assert.equal(report.type, 'fixed-clock-emotion-capture');
    assert.equal(createHash('sha256').update(JSON.stringify(report.rows)).digest('hex'), manifest.version.capture);
  } else assert.equal(report.type, 'fixed-clock-emotion-replay');
  assert.equal(report.build, manifest.build);
  assert.equal(report.bundle, manifest.bundle);
  assert.deepEqual(report.version, manifest.version);
  assert.equal(report.version.rules, 'vad-1');
  assert.equal(report.halfLife, 12 * 3600000);
  assert.deepEqual(report.baseline, [0.15, 0.05, 0.1]);
  assert.equal(report.rows.length, 30);
  assert.deepEqual(
    report.rows.map(row => [row.id, row.transcript]),
    manifest.manifest.map(row => [row.id, row.transcript])
  );
  const violations = [];
  const tones = { bright: 0, gentle: 0, warm: 0 };
  for (const { id, steps } of report.rows) {
    assert.deepEqual(
      steps.map(s => s.day),
      [1, 3, 5]
    );
    let previous = report.baseline;
    for (const [index, { day, version, vad, tone }] of steps.entries()) {
      assert.equal(version, index + 1);
      assert.ok(Array.isArray(vad) && vad.length === 3 && vad.every(Number.isFinite));
      // A local listening request can override the VAD-derived tone. Use the sealed per-turn
      // expression for a captured reply. Synthetic replays still require the original VAD mapping.
      if (captured) assert.ok(typeof tone === 'string' && Object.hasOwn(tones, tone));
      else assert.equal(tone, vad[0] < 0.1 ? 'gentle' : vad[0] > 0.3 ? 'bright' : 'warm');
      tones[tone]++;
      const excess = vad.some((value, i) => {
        const base = report.baseline[i];
        const decayed = base + (previous[i] - base) * 2 ** ((-48 * 3600000) / report.halfLife);
        return Math.abs(value) > 1 || Math.abs(value - decayed) > 0.2 + 1e-12;
      });
      if (excess) violations.push({ id, day });
      previous = vad;
    }
  }
  return { build: report.build, bundle: report.bundle, conversations: report.rows.length, tones, violations };
}

export function readTrajectory(file) {
  const [header, ...rows] = readFileSync(file, 'utf8').trim().split('\n').map(JSON.parse);
  return { ...header, rows };
}

if (import.meta.main) {
  const [folder, output] = process.argv.slice(2);
  if (!folder || !output) throw Error('node scripts/review/trajectory.mjs <材料目录> <新建记录.jsonl>');
  const manifest = verifyKit(folder);
  if (manifest.version.capture !== undefined) throw Error('本机批次已附带同批 trajectory.jsonl，不能用合成回放替换');
  const observed = await laboratory(async ({ name, docker, compose }) => {
    const id = `${name}-trajectory`;
    assert.equal(docker(['inspect', '--format', '{{.Image}}', compose('ps', '-q', 'mock')]), manifest.build);
    const replay = JSON.parse(
      compose(
        'run',
        '--no-deps',
        '--name',
        id,
        '-T',
        '-e',
        'MOMO_EVALUATION=isolated',
        '-e',
        'MOMO_GREETING=off',
        '-e',
        'MOMO_SPEECH=off',
        '-e',
        'TEST_WORKER_URL=postgres://momo_worker:local-worker@postgres/momo',
        '-v',
        `${join(import.meta.dirname, 'trajectory-replay.mjs')}:/momo/scripts/review/trajectory-replay.mjs:ro`,
        '-v',
        `${resolve(folder, 'samples.json')}:/tmp/replay-samples.json:ro`,
        'api',
        'node',
        'scripts/review/trajectory-replay.mjs'
      )
    );
    const build = docker(['inspect', '--format', '{{.Image}}', id]);
    return { type: 'fixed-clock-emotion-replay', build, ...replay };
  });
  const result = checkTrajectory(manifest, observed);
  const { rows, ...header } = observed;
  writeFileSync(output, [header, ...rows].map(row => JSON.stringify(row)).join('\n') + '\n', { flag: 'wx' });
  console.log(JSON.stringify(result));
  if (result.violations.length) process.exitCode = 1;
}
