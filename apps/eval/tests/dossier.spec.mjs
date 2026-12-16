import { test, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { roles } from '../dist/admission.js';
test('206 · offline readiness, separate public keys, exact payload and refusal after a scope change', () => {
  const folder = mkdtempSync(join(tmpdir(), 'ember-dossier-'));
  const command = (...args) =>
    spawnSync(process.execPath, [join(import.meta.dirname, '../dist/dossier.js'), ...args], { encoding: 'utf8' });
  const scope = {
    build: 'test',
    environment: 'isolated',
    model: 'mock',
    policy: 'policy',
    config: 'test',
    region: 'local',
    cohort: 'synthetic',
    minimumAge: 18,
    invitation: 'fixture',
    channel: 'text',
    receivers: ['mock']
  };
  const current = join(folder, 'scope.json'),
    file = join(folder, 'input.json');
  const verify = () => command('verify', current, file, folder);
  const rehearse = () => command('rehearse', current, file, folder);
  try {
    writeFileSync(current, JSON.stringify(scope));
    const d = JSON.parse(command('init', current).stdout);
    expect(d.decision).toBe('hold');
    expect(d.evidence.every(row => row.result === 'insufficient')).toBe(true);
    writeFileSync(file, JSON.stringify(d));
    expect(verify().status).toBe(1);
    const closed = rehearse();
    expect(closed.status).toBe(1);
    expect(JSON.parse(closed.stdout)).toMatchObject({ matched: true, eligible: false, decision: 'hold' });
    d.decision = 'eligible';
    for (const row of d.evidence) Object.assign(row, { result: 'pass', reference: 'synthetic', owner: 'test' });
    writeFileSync(file, JSON.stringify(d));
    const data = command('payload', file).stdout;
    for (const role of roles) {
      const { privateKey, publicKey } = generateKeyPairSync('ed25519');
      writeFileSync(join(folder, `${role}.pem`), publicKey.export({ type: 'spki', format: 'pem' }));
      d.signatures[role] = sign(null, Buffer.from(data), privateKey).toString('base64');
    }
    writeFileSync(file, JSON.stringify(d));
    expect(verify().status).toBe(0);
    const open = rehearse();
    expect(open.status).toBe(0);
    expect(
      JSON.parse(open.stdout)
        .cases.filter(row => row.allowed)
        .map(row => row.id)
    ).toEqual(['in-scope']);
    writeFileSync(current, JSON.stringify({ ...scope, config: 'changed' }));
    expect(verify().status).toBe(1);
    expect(rehearse().status).toBe(1);
    writeFileSync(join(folder, 'product.pem'), 'invalid');
    expect(verify().status).toBe(2);
    expect(rehearse().status).toBe(2);
  } finally {
    rmSync(folder, { force: true, recursive: true });
  }
});
