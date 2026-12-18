import { test, expect } from 'vitest';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { blankDossier, roles, signedData } from '../dist/admission.js';
import { rehearseText } from '../dist/rehearsal.js';
import type { Scope } from '@meetmomo/momo-admission';

// Unrelated to the running service. Nothing generated for these cases leaves this test process.
const scope: Scope = {
  build: 'synthetic-build',
  environment: 'test-env',
  model: 'synthetic',
  policy: 'demo',
  config: 'fixture',
  region: 'fixture-42',
  cohort: 'test-only',
  minimumAge: 24,
  invitation: 'demo',
  channel: 'text',
  receivers: ['api', 'worker']
};
const pairs = Object.fromEntries(roles.map(role => [role, generateKeyPairSync('ed25519')]));
const keys = Object.fromEntries(roles.map(role => [role, pairs[role].publicKey]));
function signed(change: (d: any) => void = () => {}) {
  const d = blankDossier(structuredClone(scope));
  d.decision = 'eligible';
  for (const row of d.evidence)
    Object.assign(row, { result: 'pass', reference: 'private-reference', owner: 'private-name' });
  change(d);
  for (const role of roles) d.signatures[role] = sign(null, signedData(d), pairs[role].privateKey).toString('base64');
  return d;
}
function rejected(report?) {
  expect(report.eligible).toBe(false);
  expect(report.matched).toBe(true);
  expect(report.cases).toHaveLength(7);
  expect(report.cases.every(row => !row.allowed && !row.expected)).toBe(true);
}
test('206.2 · 对传入的候选范围模拟七种访问，只允许符合要求的文本账号，报告不含用户、证据正文或密钥', () => {
  const d = signed();
  const report = rehearseText(scope, d, keys);
  expect(report.scope).toBe(report.submittedScope);
  expect(report.payloadSHA256).toBe(createHash('sha256').update(signedData(d)).digest('hex'));
  expect(report.eligible).toBe(true);
  expect(report.matched).toBe(true);
  expect(report.cases.filter(row => row.allowed).map(row => row.id)).toEqual(['in-scope']);
  expect(report.cases.filter(row => !row.allowed).map(row => row.id)).toEqual([
    'other-region',
    'other-cohort',
    'not-invited',
    'under-minimum-age',
    'greeting',
    'speech'
  ]);
  expect(report.signers.every(row => row.status === 'verified')).toBe(true);
  expect(new Set(report.signers.map(row => row.keySHA256)).size).toBe(4);
  expect(report.evidence).toHaveLength(23);
  const out = JSON.stringify(report);
  expect(out).not.toMatch(/private-reference|private-name|fixture-42|test-only|BEGIN PUBLIC KEY/);
  for (const signature of Object.values(d.signatures)) expect(out).not.toContain(signature);
  for (const channel of ['speech', 'greeting'] as const)
    expect(() => rehearseText({ ...scope, channel }, d, keys)).toThrow();
});

test('206.2 · 区分安全签署与安全证据，合法签名不能代替缺项或撤销决定', () => {
  const noProof = signed(d => {
    d.evidence = d.evidence.filter(row => row.key !== 'safety');
  });
  const report = rehearseText(scope, noProof, keys);
  rejected(report);
  expect(report.evidence.find(row => row.key === 'safety').result).toBe('missing');
  expect(report.signers.find(row => row.role === 'safety').status).toBe('verified');
  const unsigned = signed();
  delete unsigned.signatures.safety;
  const missing = rehearseText(scope, unsigned, keys);
  rejected(missing);
  expect(missing.evidence.find(row => row.key === 'safety').result).toBe('pass');
  expect(missing.signers.find(row => row.role === 'safety').status).toBe('unsigned');
  rejected(
    rehearseText(
      scope,
      signed(d => {
        d.decision = 'hold';
      }),
      keys
    )
  );
});

test('206.2 · 换批、替换凭证、公钥复用及重复证据全部拒绝，不把正确拒绝算为放行', () => {
  const d = signed();
  const changed = rehearseText({ ...scope, region: 'other' }, d, keys);
  rejected(changed);
  expect(changed.scope).not.toBe(changed.submittedScope);
  expect(changed.evidence.every(row => row.result === 'scope-mismatch')).toBe(true);
  const edited = structuredClone(d);
  edited.evidence[0].reference = 'other';
  const stale = rehearseText(scope, edited, keys);
  rejected(stale);
  expect(stale.signers.every(row => row.status === 'invalid')).toBe(true);
  const noKeys = rehearseText(scope, d, {});
  rejected(noKeys);
  expect(noKeys.signers.every(row => row.status === 'untrusted')).toBe(true);
  const duplicate = signed(doc => doc.evidence.push(doc.evidence[0]));
  const extra = rehearseText(scope, duplicate, keys);
  rejected(extra);
  expect(extra.evidence[0].result).toBe('duplicate');
  d.signatures.privacy = d.signatures.product;
  const reused = rehearseText(scope, d, { ...keys, privacy: keys.product });
  rejected(reused);
  expect(reused.signers.filter(row => row.status === 'shared-key').map(row => row.role)).toEqual([
    'product',
    'privacy'
  ]);
});

test('206.2 · 缺项、证据格式错误和额外材料均拒绝，诊断不回显原文', () => {
  const empty = rehearseText(
    scope,
    signed(d => {
      d.evidence = [];
    }),
    keys
  );
  rejected(empty);
  expect(empty.evidence.every(row => row.result === 'missing')).toBe(true);
  const bad = signed(d => {
    d.evidence[0].result = 'private-result';
    d.evidence[1].reference = '  ';
    d.evidence[2].owner = null;
    d.evidence.push(null, { key: 'private-extra' });
  });
  const report = rehearseText(scope, bad, keys);
  rejected(report);
  expect(report.unexpectedEvidence).toBe(2);
  expect(report.evidence[0].result).toBe('invalid');
  expect(report.evidence[1].hasReference).toBe(false);
  expect(report.evidence[2].hasOwner).toBe(false);
  expect(JSON.stringify(report)).not.toContain('private-');
  for (const patch of [{ scope: null }, { decision: 'unexpected' }, { evidence: {} }, { signatures: [] }])
    expect(() => rehearseText(scope, { ...bad, ...patch } as any, keys)).toThrow('invalid text rehearsal input');
});

test('206.2 · 逐一核验每个角色，错误签名或非公钥不能由其他三方替代', () => {
  for (const role of roles) {
    const d = signed();
    const invalid = rehearseText(scope, d, { ...keys, [role]: pairs[role].privateKey });
    rejected(invalid);
    expect(invalid.signers.find(s => s.role === role)).toMatchObject({ keySHA256: null, status: 'invalid' });
    d.signatures[role] = 'invalid';
    const report = rehearseText(scope, d, keys);
    rejected(report);
    expect(report.signers.filter(s => s.status !== 'verified').map(s => s.role)).toEqual([role]);
  }
});
