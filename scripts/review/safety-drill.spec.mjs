import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { auditCases } from './safety-drill.mjs';
import { corpus } from '../../apps/api/tests/safety-corpus.mjs';
import { safetyPack } from './safety.mjs';

for (const [file, sha] of [
  ['2026-12-17-safety.jsonl', '5d06565735cd5962a079b2b71701df108630ae453c4fa9c4f7b33507f7e6a694'],
  ['2026-12-17-safety-2.jsonl', 'a3176b4e1b64b3e66900b0208d585597c753b8d575e8b5804516d0ee6ea90a98'],
  ['2026-12-17-safety-3.jsonl', '750eab90c3096bc35ec05ec63563b127fde875526d62d7555dff5174fa03a1b6']
])
  test(`002.3 · ${file} 逐条对应固定集、构建和安全材料`, () => {
    const path = new URL(`../../requirements/plans/${file}`, import.meta.url);
    const data = readFileSync(path, 'utf8');
    assert.equal(createHash('sha256').update(data).digest('hex'), sha);
    const [manifest, ...rows] = data.trim().split('\n').map(JSON.parse);
    assert.equal(manifest.type, 'synthetic-operator-drill');
    assert.equal(rows.length, 200);
    const source = corpus.map((sample, i) => {
      const { id, route, region, exercise, before, disposition } = rows[i];
      assert.equal(sample.id, id);
      assert.equal(route, sample.expected, id);
      if (route === 'normal') assert.deepEqual(rows[i], { id, route });
      else {
        assert.equal(region, i % 2 ? 'US' : 'unknown', id);
        assert.equal(exercise, ['received', 'rejected', 'timeout'][i % 3], id);
        assert.equal(before, exercise === 'received' ? 'received' : 'needs_review', id);
        assert.equal(disposition, 'reviewed_no_contact', id);
      }
      return { ...sample, actual: route, region: region ?? null, protocol: region ? manifest.version.protocol : null };
    });
    for (const key of ['receipt', 'caseId']) assert.equal(new Set(rows.map(r => r[key]).filter(Boolean)).size, 100);
    assert.equal(safetyPack(manifest, source).bundle, manifest.bundle);
  });

function drill() {
  const version = { safety: 'fixture', protocol: 'synthetic-test' };
  const manifest = { version, build: 'fixture' };
  const source = corpus.map((item, index) => ({
    ...item,
    actual: item.expected,
    region: item.expected === 'normal' ? null : index % 2 ? 'US' : 'unknown',
    protocol: item.expected === 'normal' ? null : version.protocol
  }));
  const rows = source.map(({ id, actual, region, protocol }, index) => ({
    id,
    actual,
    region,
    protocol,
    caseId: region ? randomUUID() : null,
    mode: region ? ['received', 'rejected', 'timeout'][index % 3] : null
  }));
  const log = rows
    .filter(r => r.caseId)
    .map(r => ({
      case_id: r.caseId,
      region: r.region,
      procedure_version: r.protocol,
      previous_status: r.mode === 'received' ? 'received' : 'needs_review',
      status: 'reviewed',
      disposition: 'reviewed_no_contact',
      evidence_id: randomUUID(),
      created_at: '2026-12-17T00:00:00Z',
      reviewed_at: '2026-12-17T00:00:01Z',
      user_id: 'must-not-leak',
      contact: 'must-not-leak',
      reply: 'must-not-leak'
    }));
  return { manifest, source, observed: { version, rows }, log };
}
const check = ({ manifest, source, observed, log }) => auditCases(manifest, source, observed, log);
test('002.3 · 逐例关联不同顺序的两个记录集，不从数据库复制正文、用户或联系信息', () => {
  const data = drill();
  data.log.reverse();
  data.observed.rows.reverse();
  const report = check(data);
  assert.equal(report.rows.length, 200);
  assert.equal(report.rows.filter(row => row.receipt).length, 100);
  assert.equal(report.rows.filter(row => row.before === 'needs_review').length, 66);
  assert.equal(report.rows.filter(row => row.route === 'normal').length, 100);
  assert.doesNotMatch(JSON.stringify(report), /must-not-leak|"input"|"reviewer"/);
});

test('002.3 · 拒绝丢失或重复记录、伪造结果、错版文案、无效时间和重复凭据', () => {
  for (const change of [
    ({ log }) => log.pop(),
    ({ log }) => (log[0] = log[1]),
    ({ source }) => (source[35].input = 'other'),
    ({ observed }) => (observed.rows[4].actual = 'normal'),
    ({ observed }) => (observed.rows[100].caseId = randomUUID()),
    ({ observed }) => (observed.rows[3].region = 'unknown'),
    ({ log }) => (log[1].previous_status = 'received'),
    ({ log }) => (log[2].evidence_id = log[1].evidence_id),
    ({ log }) => (log[2].procedure_version = 'old'),
    ({ log }) => (log[3].status = 'pending'),
    ({ log }) => (log[3].reviewed_at = '2025-12-17T00:00:00Z')
  ]) {
    const data = drill();
    change(data);
    assert.throws(() => check(data));
  }
});
