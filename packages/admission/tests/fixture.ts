// Test-only signers. Only public keys, synthetic profiles and the test decision are written to disk.
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { blankDossier, roles, rehearsalScope, signedData } from '../dist/index.js';

export function rehearsal(build?, options: { scope?: Record<string, unknown> } = {}) {
  const temp = mkdtempSync(join(tmpdir(), 'momo-rehearsal-'));
  const trust = join(temp, 'trust');
  const directory = join(temp, 'decision');
  for (const path of [trust, directory]) mkdirSync(path, { mode: 0o755 });
  const write = (path?, contents?) => {
    writeFileSync(path + '.tmp', contents, { mode: 0o644 });
    renameSync(path + '.tmp', path);
  };
  const keys = new Map();
  for (const role of roles) {
    const { privateKey, publicKey } = generateKeyPairSync('ed25519');
    keys.set(role, privateKey);
    write(join(trust, `${role}.pem`), publicKey.export({ type: 'spki', format: 'pem' }));
  }
  const scope = rehearsalScope(build, 'US', options.scope);
  function decide(change: (d: any) => unknown = () => {}) {
    const d = blankDossier(scope);
    d.decision = 'eligible';
    for (const row of d.evidence)
      Object.assign(row, {
        owner: 'synthetic-test',
        reference: `test-only/${row.key}`,
        result: 'pass',
        retest: 'fixture'
      });
    change(d);
    for (const role of roles) d.signatures[role] = sign(null, signedData(d), keys.get(role)).toString('base64');
    write(join(directory, 'dossier.json'), JSON.stringify(d));
  }
  function profile(changes = {}) {
    const a = { age: 18, invited: true, cohort: 'synthetic', region: 'US', ...changes };
    // The second identity is provisioned with an unknown home region even if this file says otherwise.
    write(join(trust, 'profiles.json'), JSON.stringify({ 'synthetic-a': a, 'synthetic-b': a }));
  }
  // Fictional names for the rehearsal only. A real plan is written and signed off by the safety lead.
  function oncall(changes = {}) {
    write(
      join(trust, 'oncall.json'),
      JSON.stringify({
        version: 'oncall-test-1',
        owner: '演练安全负责人',
        timezone: 'UTC',
        responseSeconds: 0.2,
        receivers: [
          { id: 'primary', name: '演练值班员甲', endpoint: 'http://mock:3000/oncall/primary' },
          { id: 'backup', name: '演练值班员乙', endpoint: 'http://mock:3000/oncall/backup' }
        ],
        shifts: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '23:59', chain: ['primary', 'backup'] }],
        offHours: { mode: 'receivers', chain: ['backup'] },
        ...changes
      })
    );
  }
  profile();
  oncall();
  return {
    env: {
      MOMO_ADMISSION_DIR: directory,
      MOMO_ADMISSION_TRUST: trust,
      MOMO_ADMISSION_BUILD: build,
      MOMO_ADMISSION_REGION: 'US',
      MOMO_SYNTHETIC: 'true',
      MOCK_ORIGIN: 'http://mock:3000',
      MOMO_GREETING: 'off',
      MOMO_SPEECH: 'off',
      ...(options.scope?.cohort ? { MOMO_ADMISSION_COHORT: String(options.scope.cohort) } : {}),
      ...(options.scope?.invitation ? { MOMO_ADMISSION_INVITATION: String(options.scope.invitation) } : {}),
      ...(options.scope?.minimumAge ? { MOMO_ADMISSION_MINIMUM_AGE: String(options.scope.minimumAge) } : {}),
      ...(options.scope?.receivers ? { MOMO_ADMISSION_RECEIVERS: (options.scope.receivers as string[]).join(',') } : {})
    },
    decide,
    profile,
    oncall,
    cleanup: () => rmSync(temp, { recursive: true, force: true })
  };
}
