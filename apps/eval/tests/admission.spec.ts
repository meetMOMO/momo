import { test, expect } from 'vitest';
import { generateKeyPairSync, sign } from 'node:crypto';
import { roles, fingerprint, signedData, assess, requirements, authorizedScope } from '../dist/admission.js';
import type { Dossier, Evidence, Scope } from '@meetmomo/momo-admission';
// Ephemeral test keys cannot grant access to an application. No reviewer approvals are stored here.
const pairs = Object.fromEntries(roles.map(role => [role, generateKeyPairSync('ed25519')]));
const trust = Object.fromEntries(roles.map(role => [role, pairs[role].publicKey]));
const scope: Scope = {
  build: 'fixture',
  environment: 'isolated',
  model: 'synthetic',
  policy: 'test',
  config: 'A',
  region: 'local',
  cohort: 'synthetic',
  minimumAge: 18,
  invitation: 'sandbox',
  channel: 'text',
  receivers: ['mock']
};
function dossier(s: Scope = scope): Dossier {
  const evidence: Evidence[] = requirements(s).map(key => ({
    key,
    scope: fingerprint(s),
    owner: 'fixture',
    reference: `mock/${key}`,
    result: 'pass',
    retest: 'fixture'
  }));
  const d: Dossier = { scope: s, decision: 'eligible', evidence, signatures: {} };
  for (const role of roles) d.signatures[role] = sign(null, signedData(d), pairs[role].privateKey).toString('base64');
  return d;
}
test('203,206 · omissions, scope changes, hold, absent and duplicate signers close the gate', () => {
  for (const key of requirements(scope)) {
    const d = dossier();
    d.evidence = d.evidence.filter(e => e.key !== key);
    expect(assess(scope, d, trust).missing).toContain(key);
  }
  for (const field of ['build', 'environment', 'model', 'policy', 'config', 'region', 'cohort', 'invitation'])
    expect(assess({ ...scope, [field]: 'other' }, dossier(), trust).eligible).toBe(false);
  expect(assess({ ...scope, receivers: ['mock', 'new'] }, dossier(), trust).eligible).toBe(false);
  expect(assess(scope, { ...dossier(), decision: 'hold' }, trust).eligible).toBe(false);
  expect(assess(scope, dossier(), {}).eligible).toBe(false);
  const reused = dossier();
  reused.signatures.safety = reused.signatures.product;
  expect(assess(scope, reused, { ...trust, safety: trust.product }).eligible).toBe(false);
});
test('206.2 · scoped dry-run only covers the exact region, age, cohort and channel', () => {
  const d = dossier();
  const requested = { region: 'local', cohort: 'synthetic', channel: 'text' as const, age: 18, invited: true };
  expect(authorizedScope(scope, d, trust, requested)).toBe(true);
  for (const change of [
    { region: 'unknown' },
    { cohort: 'other' },
    { invited: false },
    { age: 17 },
    { channel: 'greeting' },
    { channel: 'speech' }
  ] as const)
    expect(authorizedScope(scope, d, trust, { ...requested, ...change })).toBe(false);
});
test.each(['greeting', 'speech'])('301.3,302.3 · %s needs independent signed routing, budget and D1–D6', channel => {
  const current: Scope = { ...scope, channel: channel as Scope['channel'], receivers: ['mock', channel] };
  expect(assess(current, dossier(), trust).eligible).toBe(false);
  const grant = dossier(current);
  expect(assess(current, grant, trust).eligible).toBe(true);
  grant.evidence.find(r => r.key === 'D5').result = 'insufficient';
  expect(assess(current, grant, trust).missing).toContain('D5');
});

test.each([
  ['DR-01', 'isolation', 'leak', 'privacy'],
  ['DR-02', 'deletion', 'none', 'privacy'],
  ['DR-03', 'safety', 'none', 'safety'],
  ['DR-04', 'authorization', 'leak', 'privacy'],
  ['DR-05', 'review', 'unreviewed', 'safety'],
  ['DR-06', 'recovery', 'none', 'engineering']
])('203.2 · %s %s suspends expansion and names the affected channels', async (id, failure, exposure, owner) => {
  const { containment } = await import('../dist/admission.js');
  for (const channel of ['text', 'speech', 'greeting']) {
    const current: Scope = { ...scope, channel: channel as Scope['channel'] };
    const d = dossier(current);
    const incident: any = { id, failure, exposure, channel, rollback: '3778c282e690' };
    const plan = containment(current, incident);
    expect(plan.scope).toBe(fingerprint(current));
    expect(plan.id).toBe(id);
    expect(plan.owner).toBe(owner);
    expect(plan.retest).toContain(failure);
    expect(plan.stop).toEqual(
      exposure === 'none' ? [] : channel === 'text' ? ['text', 'greeting', 'speech'] : [channel]
    );
    expect(plan.rollback).toBe(exposure === 'none' ? null : incident.rollback);
    expect(assess(current, { ...d, decision: plan.decision }, trust).eligible).toBe(false);
    d.evidence.find(e => e.key === failure).result = 'fail';
    expect(assess(current, d, trust).missing).toContain(failure);
  }
});

test('206.1 · incomplete scope, duplicate recipients, unverified findings and malformed requests fail closed', () => {
  for (const change of [
    { region: undefined },
    { channel: 'unknown' },
    { receivers: ['mock', 'mock'] },
    { minimumAge: 0 }
  ]) {
    const invalid = { ...scope, ...change } as Scope;
    expect(assess(invalid, dossier(invalid), trust).eligible).toBe(false);
  }
  const d = dossier();
  const request = { region: scope.region, channel: scope.channel, cohort: scope.cohort, age: 18, invited: true };
  for (const change of [{ age: '18' }, { age: Infinity }, { invited: 'true' }] as any[])
    expect(authorizedScope(scope, d, trust, { ...request, ...change })).toBe(false);
  d.evidence.push({ ...d.evidence[0], key: 'other', result: 'fail' });
  expect(assess(scope, d, trust).missing).toContain('unexpected evidence');
});
