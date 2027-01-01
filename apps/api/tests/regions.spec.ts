import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { evaluated, regionBlockers } from '../dist/chat/signup.js';
import { loadConfig } from '../dist/config.js';

// MOMO-US-214: which regions take new people, and which models were evaluated for them.
const now = new Date('2026-12-26T04:00:00Z');
const conclusion = {
  passed: true,
  date: '2026-12-25',
  decidedBy: '林某',
  report: '第 1 版',
  reply: { model: 'home-1' },
  safety: { model: 'guard-1', digest: '0123456789abcdef' }
};
let folder: string;
beforeEach(() => void (folder = mkdtempSync(join(tmpdir(), 'momo-regions-'))));
afterEach(() => rmSync(folder, { recursive: true, force: true }));
const settings = () => ({
  checks: true,
  trial: false,
  support: { line: { checked: '2026-12-01' } },
  models: { reply: { model: 'home-1' }, safety: { own: { model: 'guard-1', digest: '0123456789ab' } } },
  evidence: folder,
  placement: { home: 'CN' }
});
const write = (value: unknown) => writeFileSync(join(folder, '409.json'), JSON.stringify(value));
const places = (...regions: object[]): any => ({ all: async () => regions });
const region = (code: string, model: string | undefined, change: object = {}) => ({
  code,
  opened: true,
  phone_checked: '2026-12-20',
  engine: { closed: !model, provider: model ? { external: { model } } : {}, support: { region: code, line: {} } },
  ...change
});
const about = async (found: Promise<Map<string, string[]>>, code: string) => (await found).get(code)?.join('；');

test('214 · 评测结论按区域认，没写区域的算服务器自己的', async () => {
  write([conclusion, { ...conclusion, region: 'SG', reply: { model: 'abroad-1' } }, { ...conclusion, passed: false }]);
  expect(evaluated(settings(), now)).toEqual({ CN: ['home-1'], SG: ['abroad-1'] });
  const found = regionBlockers(settings(), places(region('CN', 'abroad-1'), region('SG', 'abroad-1')), now);
  expect(await about(found, 'CN')).toMatch(/测的不是现在用的模型/);
  expect(await about(found, 'SG')).not.toMatch(/409/);
  write(conclusion);
  expect(await about(regionBlockers(settings(), places(region('SG', 'home-1')), now), 'SG')).toMatch(
    /没有外部模型评测/
  );
  write('nonsense');
  expect(evaluated(settings(), now)).toEqual({});
});

test('214 · 没开放、没供应商、录音要发到外面，都不收新用户', async () => {
  write(conclusion);
  const found = regionBlockers(
    settings(),
    places(
      region('CN', 'home-1', { opened: false }),
      region('SG', undefined),
      region('US', 'home-1', {
        engine: { provider: { external: { model: 'home-1' } }, externalTranscription: {}, support: { region: 'US' } }
      })
    ),
    now
  );
  expect(await about(found, 'CN')).toMatch(/还没有开放这个区域/);
  expect(await about(found, 'SG')).toMatch(/没有能用的回复供应商/);
  // Nobody replies there, so there is no model that the conclusion could be about.
  expect(await about(found, 'SG')).not.toMatch(/409/);
  expect(await about(found, 'US')).toMatch(/语音识别还在用外部接口.*没有核对过的求助热线/);
});

test('214 · 后台没设服务器自己的区域时，照原来的条件算', async () => {
  write(conclusion);
  const found = await regionBlockers(settings(), places(region('SG', 'home-1')), now);
  expect([...found.keys()]).toEqual(['CN', 'SG']);
  expect(found.get('CN')!.join()).not.toMatch(/409|热线|供应商/);
});

test('414 · 供应商相关的三个设置写错时启动不了，也不把值说出来', () => {
  const env = {
    DATABASE_URL: 'postgres://momo_api@postgres/momo',
    MOMO_PROFILE: 'server',
    MOMO_SESSION_KEY: 'k'.repeat(32),
    MOMO_REPLY_BASE_URL: 'https://models.example/v1',
    MOMO_REPLY_API_KEY: 'reply-secret',
    MOMO_REPLY_MODEL: 'reply-model',
    MOMO_SAFETY_PROVIDER: 'off',
    MOMO_SUPPORT_REGION: 'CN'
  };
  expect(loadConfig(env).server!.placement).toEqual({ hosts: [], home: 'CN' });
  const good = {
    MOMO_PROVIDER_KEY: 'ab'.repeat(32),
    MOMO_SERVER_COUNTRY: 'SG',
    MOMO_PROVIDER_HOSTS: 'a.example b.example'
  };
  expect(loadConfig({ ...env, ...good }).server!.placement).toEqual({
    secret: good.MOMO_PROVIDER_KEY,
    hosts: ['a.example', 'b.example'],
    home: 'CN',
    country: 'SG'
  });
  for (const change of [{ MOMO_PROVIDER_KEY: 'wrong-value' }, { MOMO_SERVER_COUNTRY: 'wrong-value' }])
    expect(() => loadConfig({ ...env, ...change })).toThrow(
      new RegExp(`${Object.keys(change)[0]}(?!.*wrong-value)`, 's')
    );
});
