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

export type AdmissionProfile = {
  /** A trusted operator-provisioned credential. Omit for read-only eligibility files. */
  password?: string;
  age: number;
  invited: boolean;
  cohort: string;
  region: string;
};
export type AdmissionProfiles = Record<string, AdmissionProfile>;

function validProfileId(value: string) {
  return (
    value.length > 0 &&
    value.length <= 128 &&
    value === value.trim() &&
    [...value].every(character => {
      const code = character.charCodeAt(0);
      return code >= 32 && code !== 127;
    })
  );
}

function parseProfiles(value: unknown): AdmissionProfiles {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('invalid admission profiles');
  const output: AdmissionProfiles = {};
  for (const [id, raw] of Object.entries(value)) {
    if (!validProfileId(id) || !raw || typeof raw !== 'object' || Array.isArray(raw))
      throw Error('invalid admission profile');
    const profile = raw as Record<string, unknown>;
    if (
      !Number.isSafeInteger(profile.age) ||
      (profile.age as number) < 0 ||
      typeof profile.invited !== 'boolean' ||
      typeof profile.cohort !== 'string' ||
      !profile.cohort.trim() ||
      typeof profile.region !== 'string' ||
      !profile.region.trim() ||
      (profile.password !== undefined && (typeof profile.password !== 'string' || profile.password.length < 8))
    )
      throw Error('invalid admission profile');
    output[id] = {
      ...(profile.password !== undefined ? { password: profile.password as string } : {}),
      age: profile.age as number,
      invited: profile.invited,
      cohort: profile.cohort,
      region: profile.region
    };
  }
  return output;
}

/** Load operator-provisioned account metadata. Malformed files fail closed at startup. */
export function readAdmissionProfiles(path: string): AdmissionProfiles {
  return parseProfiles(JSON.parse(readFileSync(path, 'utf8')));
}
export function rehearsalScope(build: string, region: string, overrides: Partial<Scope> = {}): Scope {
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
    receivers: ['local-api', 'local-postgres', 'private-mock', 'local-worker'],
    ...overrides
  };
}
export type Admission = () => string[];
// The deployment supplies the current image and region independently of the dossier. The operator
// mounts public keys and account profiles separately from the signed decision. Never cache a grant.
export function signedRehearsal(env: NodeJS.ProcessEnv): Admission | undefined {
  const {
    MOMO_ADMISSION_DIR: directory,
    MOMO_ADMISSION_TRUST: trust,
    MOMO_ADMISSION_BUILD: build,
    MOMO_ADMISSION_REGION: region,
    MOMO_ADMISSION_PROFILE_FILE: profileFile
  } = env;
  if ([directory, trust, build, region, profileFile].every(value => value === undefined)) return undefined;
  if (
    !directory ||
    !trust ||
    trust === directory ||
    !build ||
    !/^[a-f0-9]{64}$/.test(build) ||
    !region?.trim() ||
    (env.MOMO_GREETING ?? 'off') !== 'off' ||
    (env.MOMO_SPEECH ?? 'off') !== 'off' ||
    env.MOCK_ORIGIN !== 'http://mock:3000' ||
    env.MOMO_SYNTHETIC !== 'true'
  )
    return () => [];

  let current: Scope;
  let profilePath: string | undefined;
  try {
    const age = env.MOMO_ADMISSION_MINIMUM_AGE === undefined ? 18 : Number(env.MOMO_ADMISSION_MINIMUM_AGE);
    const receivers = env.MOMO_ADMISSION_RECEIVERS?.split(',')
      .map(value => value.trim())
      .filter(Boolean);
    const cohort = env.MOMO_ADMISSION_COHORT?.trim() || 'synthetic';
    const invitation = env.MOMO_ADMISSION_INVITATION?.trim() || 'sandbox';
    if (!Number.isSafeInteger(age) || age <= 0 || age > 130 || !cohort || !invitation) return () => [];
    if (receivers && (!receivers.length || new Set(receivers).size !== receivers.length)) return () => [];
    current = rehearsalScope(build, region, {
      cohort,
      minimumAge: age,
      invitation,
      ...(receivers ? { receivers } : {})
    });
    if (profileFile) {
      readAdmissionProfiles(profileFile);
      profilePath = profileFile;
    }
  } catch {
    return () => [];
  }

  return () => {
    try {
      // Without named on-call receivers and an off-hours rule, the entry stays closed.
      if (!loadPlan(join(trust, 'oncall.json'))) return [];
      const configuredProfiles = profilePath ? readAdmissionProfiles(profilePath) : undefined;
      const profiles = configuredProfiles ? undefined : JSON.parse(readFileSync(join(trust, 'profiles.json'), 'utf8'));
      const keys = registry(trust);
      const d: Dossier = JSON.parse(readFileSync(join(directory, 'dossier.json'), 'utf8'));
      const candidates = configuredProfiles
        ? Object.entries(configuredProfiles)
        : [...syntheticRegions].map(([user, home]) => [user, { region: home }] as const);
      return candidates
        .filter(([user, candidate]) => {
          const metadata = (configuredProfiles ? candidate : profiles?.[user]) as Partial<AdmissionProfile> | undefined;
          const home = configuredProfiles ? metadata?.region : candidate.region;
          return (
            !!user &&
            home === region &&
            home !== 'unknown' &&
            metadata?.region === home &&
            authorizedScope(current, d, keys, {
              region: home,
              cohort: metadata.cohort ?? current.cohort,
              channel: 'text',
              age: metadata.age ?? 18,
              invited: metadata.invited ?? true
            })
          );
        })
        .map(([user]) => user);
    } catch {
      return [];
    }
  };
}
