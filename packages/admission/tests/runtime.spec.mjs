import { afterEach, expect, test } from 'vitest';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { assignment, parsePlan, signedRehearsal } from '../dist/index.js';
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

test('002.10 · 缺少具名值班接收方或非值班方案时入口保持关闭，恢复后按次重读', () => {
  const { env, decide, oncall } = create();
  decide();
  const check = signedRehearsal(env);
  expect(check()).toEqual(['synthetic-a']);
  for (const change of [
    { owner: '待定' },
    { receivers: [{ id: 'primary', name: 'TBD', endpoint: 'http://mock:3000/oncall/primary' }] },
    { offHours: undefined },
    { offHours: { mode: 'receivers', chain: ['missing'] } },
    { shifts: [] },
    { responseSeconds: 0 },
    { timezone: 'Mars/Olympus' }
  ]) {
    oncall(change);
    expect(check()).toEqual([]);
  }
  rmSync(join(env.EMBER_ADMISSION_TRUST, 'oncall.json'));
  expect(check()).toEqual([]);
  oncall();
  expect(check()).toEqual(['synthetic-a']);
});

test('002.10 · 值班时段按计划时区判断，跨午夜班次归属开始日，非值班按方案转交或顺延', () => {
  const plan = parsePlan({
    version: 'v1',
    owner: '安全负责人',
    timezone: 'Asia/Shanghai',
    responseSeconds: 300,
    receivers: [
      { id: 'day', name: '白班甲', endpoint: 'https://pager.invalid/day' },
      { id: 'night', name: '夜班乙', endpoint: 'https://pager.invalid/night' },
      { id: 'lead', name: '负责人丙', endpoint: 'https://pager.invalid/lead' }
    ],
    shifts: [
      { days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00', chain: ['day', 'lead'] },
      { days: [5], start: '22:00', end: '02:00', chain: ['night'] }
    ],
    offHours: { mode: 'next_shift' }
  });
  expect(plan).toBeDefined();
  const at = iso => assignment(plan, new Date(iso));
  // 2026-12-18 is a Friday. 10:00 in Shanghai is 02:00 UTC.
  expect(at('2026-12-18T02:00:00Z')).toMatchObject({ shift: 'on', chain: [{ id: 'day' }, { id: 'lead' }] });
  expect(at('2026-12-18T15:00:00Z')).toMatchObject({ shift: 'on', chain: [{ id: 'night' }] });
  expect(at('2026-12-18T17:30:00Z')).toMatchObject({ shift: 'on', chain: [{ id: 'night' }] });
  expect(at('2026-12-18T18:30:00Z')).toEqual({ shift: 'off', chain: [] });
  expect(at('2026-12-19T02:00:00Z')).toEqual({ shift: 'off', chain: [] });
  expect(
    parsePlan({ ...plan, receivers: [{ ...plan.receivers[0], endpoint: 'http://pager.invalid' }] })
  ).toBeUndefined();
});
