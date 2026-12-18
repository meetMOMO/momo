import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { root } from '../workspace.mjs';
import { checkTrajectory, readTrajectory } from './trajectory.mjs';

// 005.5: batches recorded before later safety and memory changes still verify against frozen vad-1.
for (const name of ['2026-12-17-emotion.jsonl', '2026-12-17-text-emotion.jsonl'])
  test(`005.5 · 旧轨迹 ${name} 仍按 vad-1 核验`, () => {
    const report = readTrajectory(join(root, 'requirements/plans', name));
    const manifest = {
      build: report.build,
      bundle: report.bundle,
      version: report.version,
      manifest: report.rows.map(({ id, transcript }) => ({ id, transcript }))
    };
    const result = checkTrajectory(manifest, report);
    assert.deepEqual(result.violations, []);
    assert.equal(result.conversations, 30);
  });
