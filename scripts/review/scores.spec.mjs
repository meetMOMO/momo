import assert from 'node:assert/strict';
import { test } from 'node:test';
import { summarize } from './scores.mjs';
test('独立评审拒绝缺席、重复角色和错批，按两人同时认可统计', () => {
  const manifest = { bundle: 'unit-only', manifest: Array.from({ length: 30 }, (_, n) => ({ id: `fixture-${n}` })) };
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
  b.marks['fixture-3'].voice = 0;
  assert.equal(summarize(manifest, a, b).accepted, 26);
  assert.equal(summarize(manifest, a, b).voicePass, false);
  delete b.marks['fixture-3'];
  assert.throws(() => summarize(manifest, a, b));
});
