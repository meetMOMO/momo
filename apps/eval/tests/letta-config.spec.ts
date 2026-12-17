import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { parseTrialConfig, prepareProvider } from '../dist/letta-config.js';
import { formatTrialOutput, isolatedTrial } from '../dist/letta.js';
import { configureSampling, readSampling } from '../dist/letta-trial.js';

const file = {
  OPENAI_API_KEY: 'fake-trial-key',
  OPENAI_BASE_URL: 'https://example.invalid/proxy/v1/',
  OPENAI_MODEL: 'gpt-6.2-sol',
  LETTA_EVAL_RUNS: '2',
  NODE_OPTIONS: 'ignore',
  DATABASE_URL: 'ignore'
};

test('208 · 命令行变量优先于文件，未指定时使用 OpenAI 示例默认值', () => {
  expect(parseTrialConfig({ OPENAI_API_KEY: 'fake' })).toEqual({
    key: 'fake',
    baseURL: 'https://api.openai.com/v1',
    model: 'gpt-6.2-sol',
    runs: 1
  });
  expect(parseTrialConfig({ OPENAI_MODEL: 'another-model', LETTA_EVAL_RUNS: '1' }, file)).toEqual({
    key: file.OPENAI_API_KEY,
    baseURL: 'https://example.invalid/proxy/v1',
    model: 'another-model',
    runs: 1
  });
  expect(parseTrialConfig({ OPENAI_BASE_URL: 'http://127.0.0.1:1234/v1' }, file).baseURL).toBe(
    'http://127.0.0.1:1234/v1'
  );
});

test.each([
  { OPENAI_API_KEY: '' },
  { OPENAI_API_KEY: 'fake\nvalue' },
  { OPENAI_MODEL: '' },
  { OPENAI_MODEL: 'ollama/qwen' },
  { OPENAI_BASE_URL: '' },
  { OPENAI_BASE_URL: 'not-a-url' },
  { OPENAI_BASE_URL: 'http://example.invalid/v1' },
  { OPENAI_BASE_URL: 'https://user:pass@example.invalid/v1' },
  { OPENAI_BASE_URL: 'https://example.invalid/v1?token=fake' },
  { OPENAI_BASE_URL: 'https://example.invalid/v1#fragment' },
  { OPENAI_BASE_URL: 'file:///tmp/invalid' },
  { LETTA_EVAL_RUNS: '2.0' },
  { LETTA_EVAL_RUNS: '6' }
])('208 · 错误配置在启动前拒绝，不回显值：%j', override => {
  expect(() => parseTrialConfig(override, file)).toThrow(
    /^Invalid (OPENAI_API_KEY|OPENAI_MODEL|OPENAI_BASE_URL|LETTA_EVAL_RUNS)$/
  );
});

test('208 · 只有隔离进程接收密钥，临时 provider 只存 endpoint 和占位符', async () => {
  let path;
  await isolatedTrial(async (_, env) => {
    const config = parseTrialConfig({}, file);
    const child = await prepareProvider(env, config);
    expect(child).toEqual({ ...env, OPENAI_API_KEY: file.OPENAI_API_KEY, OPENAI_MODEL: file.OPENAI_MODEL });
    expect(child).not.toHaveProperty('NODE_OPTIONS');
    expect(child).not.toHaveProperty('DATABASE_URL');
    path = join(env.LETTA_LOCAL_BACKEND_DIR, 'providers', 'auth.json');
    const text = await readFile(path, 'utf8');
    expect(text).not.toContain(config.key);
    expect(JSON.parse(text).providers.openai).toMatchObject({
      base_url: config.baseURL,
      auth: { type: 'api', key: 'not-needed' }
    });
    if (process.platform !== 'win32') expect((await stat(path)).mode & 0o777).toBe(0o600);
    return true;
  });
  expect(existsSync(path)).toBe(false);
});

test('208 · 读回独立的持久设置只保留推理等级和输出上限，不能拿 update 返回值代替', async () => {
  const settings = { reasoning: { reasoning_effort: 'medium' }, max_tokens: 512 };
  const agents = {
    async update(id, params) {
      expect(id).toBe('agent');
      expect(params).toEqual({ modelSettings: settings });
      return { model_settings: settings };
    },
    async retrieve() {
      return { model_settings: { privateField: 'not-logged' } };
    }
  };
  expect(await configureSampling(agents as any, 'agent')).toEqual({
    reasoning: { reasoning_effort: null },
    max_tokens: null
  });
  expect(await readSampling({ retrieve: async () => ({ model_settings: settings }) } as any, 'agent')).toEqual(
    settings
  );
});

test('208 · 即使服务在合成回复里回显凭据，JSON 报告也遮蔽地址与密钥', () => {
  const config = parseTrialConfig({}, file);
  const text = formatTrialOutput(
    { ok: false, reports: [{ reply: `synthetic ${config.key} ${config.baseURL}/responses` }] },
    config
  );
  expect(text).not.toContain(config.key);
  expect(text).not.toContain(config.baseURL);
  expect(JSON.parse(text)).toEqual({ ok: false, reports: [{ reply: 'synthetic [redacted] [endpoint]/responses' }] });
});
