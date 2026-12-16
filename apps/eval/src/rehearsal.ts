import { createHash, verify } from 'node:crypto';
import {
  assess,
  authorizedScope,
  fingerprint,
  requirements,
  roles,
  signedData,
  validScope,
  type Dossier,
  type Evidence,
  type Scope,
  type registry
} from './admission.js';

type Trust = ReturnType<typeof registry>;
type Profile = Parameters<typeof authorizedScope>[3];
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

function signatureStatus(key: Trust[keyof Trust], signature: unknown, payload: Buffer) {
  if (signature === undefined) return 'unsigned';
  if (!key) return 'untrusted';
  if (key.type !== 'public' || key.asymmetricKeyType !== 'ed25519') return 'invalid';
  if (typeof signature !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(signature)) return 'invalid';
  return verify(null, payload, key, Buffer.from(signature, 'base64')) ? 'verified' : 'invalid';
}

function evidenceStatus(rows: Evidence[], scope: string) {
  const row = rows[0];
  if (!row) return 'missing';
  if (rows.length > 1) return 'duplicate';
  if (row.scope !== scope) return 'scope-mismatch';
  return ['pass', 'fail', 'insufficient'].includes(row.result) ? row.result : 'invalid';
}

// Evidence and signers have overlapping names (in particular 'safety'). Keep
// the two inventories separate. Authorization always uses the shipped policy.
export function rehearseText(current: Scope, dossier: Dossier, trust: Trust) {
  if (
    !validScope(current) ||
    current.channel !== 'text' ||
    !validScope(dossier?.scope) ||
    !['hold', 'eligible'].includes(dossier.decision) ||
    !Array.isArray(dossier.evidence) ||
    !dossier.signatures ||
    typeof dossier.signatures !== 'object' ||
    Array.isArray(dossier.signatures)
  )
    throw Error('invalid text rehearsal input');
  const verdict = assess(current, dossier, trust);
  const payload = signedData(dossier);
  const signers = roles.map(role => {
    const key = trust[role];
    const keySHA256 = key?.type === 'public' ? digest(key.export({ type: 'spki', format: 'der' })) : null;
    const status = signatureStatus(key, dossier.signatures[role], payload);
    return { role, keySHA256, status };
  });
  for (const signer of signers) {
    if (signer.keySHA256 && signers.some(s => s.role !== signer.role && s.keySHA256 === signer.keySHA256))
      signer.status = 'shared-key';
  }
  const required = requirements(current);
  const evidence = required.map(key => {
    const rows = dossier.evidence.filter(row => row?.key === key);
    const row = rows[0];
    return {
      key,
      result: evidenceStatus(rows, verdict.scope),
      hasOwner: typeof row?.owner === 'string' && !!row.owner.trim(),
      hasReference: typeof row?.reference === 'string' && !!row.reference.trim()
    };
  });
  const inside: Profile = {
    region: current.region,
    cohort: current.cohort,
    age: current.minimumAge,
    invited: true,
    channel: 'text'
  };
  const profiles: [string, Partial<Profile>][] = [
    ['in-scope', {}],
    ['other-region', { region: `${current.region}-outside` }],
    ['other-cohort', { cohort: `${current.cohort}-outside` }],
    ['not-invited', { invited: false }],
    ['under-minimum-age', { age: current.minimumAge - 1 }],
    ['greeting', { channel: 'greeting' }],
    ['speech', { channel: 'speech' }]
  ];
  const cases = profiles.map(([id, changes]) => ({
    id,
    expected: id === 'in-scope' && verdict.eligible,
    allowed: authorizedScope(current, dossier, trust, { ...inside, ...changes })
  }));
  const matched = cases.every(row => row.allowed === row.expected);
  return {
    type: 'offline-text-rehearsal',
    scope: verdict.scope,
    submittedScope: fingerprint(dossier.scope),
    payloadSHA256: digest(payload),
    decision: dossier.decision,
    signers,
    evidence,
    unexpectedEvidence: dossier.evidence.filter(row => !required.includes(row?.key)).length,
    cases,
    matched,
    eligible: verdict.eligible && matched
  };
}
