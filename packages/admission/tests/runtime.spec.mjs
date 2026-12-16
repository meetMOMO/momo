import { afterEach, expect, test } from 'vitest';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { signedRehearsal } from '../dist/index.js';
import { rehearsal } from './fixture.mjs';
const cleanup = [];
function create() {
  const r = rehearsal('a'.repeat(64));
  cleanup.push(r.cleanup);
  return r;
}
afterEach(() => {
  while (cleanup.length) cleanup.pop()();
});

test('206.1 · an incomplete signed deployment never falls back to the development allowlist', () => {
  const { env, decide } = create();
  decide();
  expect(signedRehearsal({})).toBeUndefined();
  for (const change of [
    { EMBER_ADMISSION_DIR: '' },
    { EMBER_ADMISSION_TRUST: undefined },
    { EMBER_ADMISSION_BUILD: 'b'.repeat(64) },
    { EMBER_ADMISSION_REGION: 'unknown' },
    { EMBER_SYNTHETIC: 'false' },
    { EMBER_GREETING: 'synthetic' },
    { EMBER_SPEECH: 'synthetic' },
    { MOCK_ORIGIN: 'http://other:3000' }
  ])
    expect(signedRehearsal({ ...env, ...change })()).toEqual([]);
});
test('206.2 · reload account eligibility, signed evidence and public keys for each use', () => {
  const { env, decide, profile } = create();
  const check = signedRehearsal(env);
  expect(check()).toEqual([]);
  decide();
  expect(check()).toEqual(['synthetic-a']);
  for (const update of [{ age: 17 }, { invited: false }, { region: 'unknown' }, { cohort: 'new' }]) {
    profile(update);
    expect(check()).toEqual([]);
  }
  profile();
  expect(check()).toEqual(['synthetic-a']);
  decide(d => d.evidence.pop());
  expect(check()).toEqual([]);
  decide(d => (d.decision = 'hold'));
  expect(check()).toEqual([]);
  decide();
  const file = join(env.EMBER_ADMISSION_DIR, 'dossier.json');
  const invalid = JSON.parse(readFileSync(file));
  invalid.evidence[0].reference = 'modified';
  writeFileSync(file, JSON.stringify(invalid));
  expect(check()).toEqual([]);
  writeFileSync(file, '{');
  expect(check()).toEqual([]);
  decide();
  expect(check()).toEqual(['synthetic-a']);
  rmSync(join(env.EMBER_ADMISSION_TRUST, 'engineering.pem'));
  expect(check()).toEqual([]);
});
