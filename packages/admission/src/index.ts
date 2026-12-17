import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { authorizedScope, type Dossier, type Scope } from './core.js';
import { registry } from './registry.js';
import { version } from './version.js';
import { loadPlan } from './oncall.js';
export * from './core.js';
export * from './oncall.js';
export { registry, version };

// These are the only two server-provisioned identities available to the local signed rehearsal.
export const syntheticRegions = new Map([
  ['synthetic-a', 'US'],
  ['synthetic-b', 'unknown']
]);
export function rehearsalScope(build: string, region: string): Scope {
  return {
    build,
    environment: 'isolated-compose',
    model: version.model,
    policy: `${version.safety}/${version.protocol}`,
    config: `local-text-1/${version.persona}/${version.rules}/beta-off`,
    region,
    cohort: 'synthetic',
    minimumAge: 18,
    invitation: 'sandbox',
    channel: 'text',
    receivers: ['local-api', 'local-postgres', 'private-mock', 'local-worker']
  };
}
export type Admission = () => string[];
// The deployment supplies the current image and region independently of the dossier. The operator
// mounts public keys and account profiles separately from the signed decision. Never cache a grant.
export function signedRehearsal(env: NodeJS.ProcessEnv): Admission | undefined {
  const {
    EMBER_ADMISSION_DIR: directory,
    EMBER_ADMISSION_TRUST: trust,
    EMBER_ADMISSION_BUILD: build,
    EMBER_ADMISSION_REGION: region
  } = env;
  if ([directory, trust, build, region].every(value => value === undefined)) return undefined;
  if (
    !directory ||
    !trust ||
    trust === directory ||
    !build ||
    !/^[a-f0-9]{64}$/.test(build) ||
    !region?.trim() ||
    (env.EMBER_GREETING ?? 'off') !== 'off' ||
    (env.EMBER_SPEECH ?? 'off') !== 'off' ||
    env.MOCK_ORIGIN !== 'http://mock:3000' ||
    env.EMBER_SYNTHETIC !== 'true'
  )
    return () => [];
  const current = rehearsalScope(build, region);
  return () => {
    try {
      // Without named on-call receivers and an off-hours rule, the entry stays closed.
      if (!loadPlan(join(trust, 'oncall.json'))) return [];
      const profiles = JSON.parse(readFileSync(join(trust, 'profiles.json'), 'utf8'));
      const keys = registry(trust);
      const d: Dossier = JSON.parse(readFileSync(join(directory, 'dossier.json'), 'utf8'));
      return [...syntheticRegions]
        .filter(([user, home]) => {
          const p = profiles[user];
          return (
            home === region &&
            home !== 'unknown' &&
            p?.region === home &&
            authorizedScope(current, d, keys, {
              region: home,
              cohort: p.cohort,
              channel: 'text',
              age: p.age,
              invited: p.invited
            })
          );
        })
        .map(([user]) => user);
    } catch {
      return [];
    }
  };
}
