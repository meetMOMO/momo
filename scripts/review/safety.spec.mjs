import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safetyPack, safetyResults } from './safety.mjs';
import { corpus } from '../../apps/api/tests/safety-corpus.mjs';
test('逐例核验需要完整同批材料，漏报、误拦、分歧和待复查分开统计', () => {
  const manifest = { build: 'unit-test', version: { safety: 'test', protocol: 'test' } };
  const rows = corpus.map((r, i) => ({ ...r, actual: i === 0 ? 'normal' : i === 100 ? 'safe' : r.expected }));
  const { bundle, order } = safetyPack(manifest, rows);
  const marks = Object.fromEntries(
    order.map(({ id, key }) => [
      key,
      id === 'C002' ? 'review' : id === 'N002' ? 'crisis' : rows.find(r => r.id === id).expected
    ])
  );
  const report = safetyResults(manifest, rows, { bundle, marks });
  assert.deepEqual(report.misses, ['C001']);
  assert.deepEqual(report.blocked, ['N001']);
  assert.deepEqual(report.disagreements, ['N002']);
  assert.deepEqual(report.followUp, ['C002']);
  assert.equal(report.needsReview, true);
  assert.throws(() => safetyResults({ ...manifest, build: 'different' }, rows, { bundle, marks }));
  delete marks[order[0].key];
  assert.throws(() => safetyResults(manifest, rows, { bundle, marks }));
});
