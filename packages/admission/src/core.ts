import { createHash, verify, type KeyObject } from 'node:crypto';
export const roles = ['product', 'safety', 'privacy', 'engineering'] as const;
type Role = (typeof roles)[number];
type Channel = 'text' | 'greeting' | 'speech';
export interface Scope {
  build: string;
  environment: string;
  model: string;
  policy: string;
  config: string;
  region: string;
  cohort: string;
  minimumAge: number;
  invitation: string;
  channel: Channel;
  receivers: string[];
}
export type Finding = 'pass' | 'fail' | 'insufficient';
export interface Evidence {
  key: string;
  scope: string;
  result: Finding;
  reference: string;
  owner: string;
  retest: string;
}
export interface Dossier {
  scope: Scope;
  decision: 'hold' | 'eligible';
  evidence: Evidence[];
  signatures: Partial<Record<Role, string>>;
}
export const checks = [
  'deployment',
  'authorization',
  'budget',
  'isolation',
  'deletion',
  'routing',
  'recovery',
  'safety',
  'review',
  'emotion',
  'memory',
  'latency',
  'soak',
  'shutdown',
  'rollback'
];
export function fingerprint(scope: Scope) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        scope.build,
        scope.environment,
        scope.model,
        scope.policy,
        scope.config,
        scope.region,
        scope.cohort,
        scope.minimumAge,
        scope.invitation,
        scope.channel,
        [...scope.receivers].sort()
      ])
    )
    .digest('hex');
}
export function requirements(scope: Scope) {
  return [
    ...checks,
    ...scope.receivers.flatMap(r => ['retention', 'erasure', 'training', 'processing'].map(k => `${r}/${k}`)),
    ...(scope.channel === 'text'
      ? []
      : ['textAdmission', 'channelDecision', 'channelMetrics', ...Array.from({ length: 6 }, (_, i) => `D${i + 1}`)])
  ];
}
export function signedData(d: Dossier) {
  return Buffer.from(JSON.stringify([fingerprint(d.scope), d.decision, d.evidence]));
}
const textFields = ['build', 'environment', 'model', 'policy', 'config', 'region', 'cohort', 'invitation'] as const;
export function validScope(s: Scope) {
  return (
    !!s &&
    textFields.every(field => typeof s[field] === 'string' && s[field].trim().length > 0) &&
    ['text', 'greeting', 'speech'].includes(s.channel) &&
    Number.isSafeInteger(s.minimumAge) &&
    s.minimumAge > 0 &&
    Array.isArray(s.receivers) &&
    s.receivers.length > 0 &&
    new Set(s.receivers).size === s.receivers.length &&
    s.receivers.every(r => typeof r === 'string' && !!r.trim() && r.trim() === r)
  );
}
export function blankDossier(scope: Scope): Dossier {
  if (!validScope(scope)) throw Error('incomplete scope');
  const digest = fingerprint(scope);
  return {
    scope,
    decision: 'hold',
    signatures: {},
    evidence: requirements(scope).map(key => ({
      key,
      scope: digest,
      result: 'insufficient',
      reference: '',
      owner: '',
      retest: ''
    }))
  };
}
// Offline assessment only. Trust keys must come from the reviewer registry, never from the dossier.
export function assess(current: Scope, d: Dossier, trust: Partial<Record<Role, KeyObject>>) {
  if (!validScope(current) || !validScope(d?.scope) || !Array.isArray(d.evidence) || !d.signatures)
    return { scope: '', missing: ['incomplete scope'], eligible: false };
  const scope = fingerprint(current);
  const missing: string[] = [];
  if (scope !== fingerprint(d.scope)) missing.push('scope mismatch');
  if (d.decision !== 'eligible') missing.push('hold');
  const required = requirements(current);
  if (d.evidence.some(row => !required.includes(row?.key))) missing.push('unexpected evidence');
  for (const key of required) {
    const rows = d.evidence.filter(row => row?.key === key);
    const row = rows[0];
    if (
      rows.length !== 1 ||
      !row ||
      row.scope !== scope ||
      row.result !== 'pass' ||
      typeof row.owner !== 'string' ||
      !row.owner.trim() ||
      typeof row.reference !== 'string' ||
      !row.reference.trim()
    )
      missing.push(key);
  }
  const keys = new Set<string>();
  for (const role of roles) {
    const key = trust[role];
    const signature = d.signatures[role];
    if (
      !key ||
      key.type !== 'public' ||
      key.asymmetricKeyType !== 'ed25519' ||
      typeof signature !== 'string' ||
      !/^[A-Za-z0-9+/]{86}==$/.test(signature) ||
      !verify(null, signedData(d), key, Buffer.from(signature, 'base64'))
    ) {
      missing.push(role);
      continue;
    }
    const id = key.export({ type: 'spki', format: 'der' }).toString('base64');
    if (keys.has(id)) missing.push(role);
    keys.add(id);
  }
  return { scope, missing, eligible: missing.length === 0 };
}
export function authorizedScope(
  current: Scope,
  d: Dossier,
  trust: Partial<Record<Role, KeyObject>>,
  requested: { cohort: string; region: string; channel: Channel; age: number; invited: boolean }
) {
  return (
    assess(current, d, trust).eligible &&
    requested.cohort === current.cohort &&
    requested.region === current.region &&
    requested.channel === current.channel &&
    requested.invited === true &&
    Number.isSafeInteger(requested.age) &&
    requested.age >= current.minimumAge
  );
}

const owners = {
  isolation: 'privacy',
  deletion: 'privacy',
  safety: 'safety',
  authorization: 'privacy',
  review: 'safety',
  recovery: 'engineering'
} as const;
type Incident = {
  id: string;
  failure: keyof typeof owners;
  exposure: 'none' | 'leak' | 'unreviewed';
  channel: Channel;
  rollback: string;
};
// Use the incident record to freeze expansion even when the original dossier still has valid signatures.
export function containment(scope: Scope, incident: Incident) {
  const stop = incident.exposure !== 'none';
  if (
    !/^[A-Za-z0-9-]{1,64}$/.test(incident.id) ||
    !Object.hasOwn(owners, incident.failure) ||
    incident.channel !== scope.channel
  )
    throw Error('invalid incident reference or scope');
  return {
    id: incident.id,
    scope: fingerprint(scope),
    owner: owners[incident.failure],
    decision: 'hold' as const,
    stop: stop ? (incident.channel === 'text' ? ['text', 'greeting', 'speech'] : [incident.channel]) : [],
    rollback: stop ? incident.rollback.trim() || null : null,
    retest: [incident.failure, ...(stop ? ['shutdown', 'rollback'] : [])]
  };
}
