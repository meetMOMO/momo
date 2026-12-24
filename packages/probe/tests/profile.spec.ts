import { expect, test } from 'vitest';
import { checkProfile, orExit } from '../dist/profile.js';

const server = { MOMO_PROFILE: 'server', DATABASE_URL: 'postgres://momo_api@postgres/momo' };

test('401.1 · 不设 MOMO_PROFILE 时开发开关照常可用', () => {
  for (const profile of [undefined, '', '  '])
    expect(checkProfile({ MOMO_PROFILE: profile, MOMO_SYNTHETIC: 'true' })).toEqual({ server: false, problems: [] });
});

test('401.1 · MOMO_PROFILE 填错时不当作开发模式启动，也不回显填的内容', () => {
  for (const profile of ['Server', 'production', 'secret-value']) {
    const { problems } = checkProfile({ ...server, MOMO_PROFILE: profile });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('MOMO_PROFILE');
    expect(problems[0]).not.toContain(profile);
  }
});

test('401.1 · 服务器模式缺数据库连接时说明缺的是它', () => {
  expect(checkProfile(server)).toEqual({ server: true, problems: [] });
  for (const url of [undefined, '', '  ']) {
    const { problems } = checkProfile({ ...server, DATABASE_URL: url });
    expect(problems).toEqual([expect.stringContaining('缺 DATABASE_URL')]);
  }
});

test.each([
  'MOMO_SYNTHETIC',
  'MOMO_EVALUATION',
  'MOMO_GREETING',
  'MOMO_SPEECH',
  'MOMO_LOCAL_INPUT',
  'MOMO_LOCAL_SPEECH',
  'MOMO_LOCAL_SPEAKER_MODEL',
  'MOMO_ADMISSION_TRUST',
  'MOMO_ADMISSION_PROFILE_FILE',
  'MOMO_ADMISSION_COHORT',
  'MOMO_ADMISSION_REGION'
])('401.1 · %s 和服务器模式冲突，关着或留空则不算', name => {
  const { problems } = checkProfile({ ...server, [name]: 'secret-value' });
  expect(problems).toEqual([expect.stringContaining(`${name} 和 MOMO_PROFILE=server 冲突`)]);
  expect(problems[0]).not.toContain('secret-value');
  for (const off of ['', 'off', 'false', ' ']) expect(checkProfile({ ...server, [name]: off }).problems).toEqual([]);
});

test('401.1 · 多项问题一次列全', () => {
  const { problems } = checkProfile({ MOMO_PROFILE: 'server', MOMO_SYNTHETIC: 'true', MOMO_SPEECH: 'synthetic' });
  expect(problems.join('\n')).toMatch(/DATABASE_URL[\s\S]*MOMO_SYNTHETIC[\s\S]*MOMO_SPEECH/);
});

test('401.1 · 只把启动设置问题当作可直接打印的错误，别的错误照常抛出', () => {
  expect(orExit(() => 1)).toBe(1);
  expect(() =>
    orExit(() => {
      throw new TypeError('a bug');
    })
  ).toThrow(TypeError);
});

test('403 · 调试服务器可以试用未通过评估的理解模型', () => {
  expect(checkProfile({ ...server, MOMO_UNDERSTAND_TRIAL: 'true' })).toEqual({ server: true, problems: [] });
});
