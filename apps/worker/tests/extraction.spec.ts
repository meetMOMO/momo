import { expect, test } from 'vitest';
import { extractionSettings } from '../dist/extraction.js';

const hosted = {
  MOMO_EXTRACT_MODEL: 'qwen3:8b',
  MOMO_SAFETY_BASE_URL: 'http://10.0.0.8:11434/',
  MOMO_SAFETY_MODEL: 'qwen3:8b'
};

test('403 · 服务器上人物和习惯识别只用安全检查的千问，不看开发用的地址', () => {
  const env = { ...hosted, MOMO_OLLAMA_ORIGIN: 'http://127.0.0.1:9', MOMO_OLLAMA_MODEL: 'other:1b' };
  expect(extractionSettings(env, true)).toEqual({
    problems: [],
    settings: {
      origin: 'http://10.0.0.8:11434',
      model: 'qwen3:8b',
      chatModel: 'qwen3:8b',
      timeoutMs: undefined,
      keepAlive: -1,
      trial: false
    }
  });
  expect(extractionSettings({ ...hosted, MOMO_OLLAMA_KEEP_ALIVE: '2h' }, true).settings?.keepAlive).toBe('2h');
});

test('403 · 没配模型时只用规则，不要求千问的地址', () => {
  for (const model of [undefined, '', '  '])
    for (const server of [true, false])
      expect(extractionSettings({ MOMO_EXTRACT_MODEL: model }, server)).toEqual({ problems: [] });
});

test.each([
  ['缺地址', { MOMO_SAFETY_BASE_URL: '' }, '缺 MOMO_SAFETY_BASE_URL'],
  ['缺模型名', { MOMO_SAFETY_MODEL: '' }, '缺 MOMO_SAFETY_MODEL'],
  ['公网地址', { MOMO_SAFETY_BASE_URL: 'https://secret-value.example.com' }, '只能填本机或内网'],
  ['带路径', { MOMO_SAFETY_BASE_URL: 'http://10.0.0.8:11434/secret-value' }, '只能填本机或内网'],
  ['带口令', { MOMO_SAFETY_BASE_URL: 'http://me:secret-value@10.0.0.8:11434' }, '只能填本机或内网']
])('403 · 服务器上%s时不启动，也不回显填的内容', (_, change, expected) => {
  const { problems, settings } = extractionSettings({ ...hosted, ...change }, true);
  expect(settings).toBeUndefined();
  expect(problems).toEqual([expect.stringContaining(expected)]);
  expect(problems[0]).not.toContain('secret-value');
});

test('110 · 开发栈照旧用自己的 Ollama 地址、默认值、超时和试用开关', () => {
  const developer = { MOMO_EXTRACT_MODEL: 'qwen3:14b', MOMO_SAFETY_BASE_URL: 'https://example.com/v1' };
  expect(extractionSettings(developer, false).settings).toEqual({
    origin: 'http://host.docker.internal:11434',
    model: 'qwen3:14b',
    chatModel: 'qwen3:8b',
    timeoutMs: undefined,
    trial: false
  });
  const tuned = {
    ...developer,
    MOMO_OLLAMA_ORIGIN: 'http://127.0.0.1:11434',
    MOMO_OLLAMA_MODEL: 'qwen3:14b',
    MOMO_EXTRACT_TIMEOUT_MS: '30000',
    MOMO_UNDERSTAND_TRIAL: 'true'
  };
  expect(extractionSettings(tuned, false).settings).toEqual({
    origin: 'http://127.0.0.1:11434',
    model: 'qwen3:14b',
    chatModel: 'qwen3:14b',
    timeoutMs: 30000,
    trial: true
  });
  for (const value of ['0', '-1', '120001', 'soon'])
    expect(extractionSettings({ ...tuned, MOMO_EXTRACT_TIMEOUT_MS: value }, false).settings?.timeoutMs).toBeUndefined();
});
