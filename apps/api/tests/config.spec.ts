import { expect, test } from 'vitest';
import { loadConfig } from '../dist/config.js';

const base = { DATABASE_URL: 'postgres://momo_api@postgres/momo' };
const developer = { ...base, MOMO_SYNTHETIC: 'true', MOMO_LOCAL_PROJECT: 'momo' };

test('without a profile only health and probe are served', () => {
  const config = loadConfig(base);
  expect(config.synthetic).toBeUndefined();
  expect(config.local).toBeUndefined();
  expect(config.database.poolMax).toBe(10);
});

test('the developer stack mounts synthetic and local chat with the default local model', () => {
  const config = loadConfig({ ...developer, MOMO_GREETING: 'off', MOMO_SPEECH: '' });
  expect(config.synthetic?.channels).toEqual({ greeting: false, speech: false });
  expect(config.local?.ollama).toEqual({ origin: 'http://host.docker.internal:11434', model: 'qwen3:8b' });
  expect(config.local?.intent).toBeUndefined();
  expect(config.local?.openai).toBeUndefined();
});

test('labs and evaluations never mount the developer chat', () => {
  expect(loadConfig({ ...developer, MOMO_EVALUATION: 'isolated' }).local).toBeUndefined();
  expect(loadConfig({ ...base, MOMO_LOCAL_PROJECT: 'momo' }).local).toBeUndefined();
  // Any admission variable starts a (possibly closed) rehearsal, which also excludes /api/local.
  expect(loadConfig({ ...developer, MOMO_ADMISSION_REGION: 'SG' }).local).toBeUndefined();
});

test('operator settings are parsed once; blank values mean unset', () => {
  const config = loadConfig({
    ...developer,
    DATABASE_POOL_MAX: '16',
    MOMO_RECHECK_MS: '500',
    MOMO_BUILD: 'abc123',
    MOMO_OLLAMA_ORIGIN: 'http://127.0.0.1:11434/',
    MOMO_OLLAMA_MODEL: 'qwen3:14b',
    MOMO_INTENT_MODEL: 'qwen3:14b',
    MOMO_INTENT_TIMEOUT_MS: '',
    MOMO_CHAT_PROVIDER: 'openai'
  });
  expect(config.database.poolMax).toBe(16);
  expect(config.engine.recheckMs).toBe(500);
  expect(config.engine.build).toBe('abc123');
  expect(loadConfig({ ...developer, MOMO_BUILD: '' }).engine.build).toBeUndefined();
  expect(() => loadConfig({ ...developer, MOMO_BUILD: 'has space' })).toThrow();
  expect(config.local?.ollama).toEqual({ origin: 'http://127.0.0.1:11434', model: 'qwen3:14b' });
  expect(config.local?.intent).toEqual({ model: 'qwen3:14b', timeoutMs: undefined, trial: false });
  // A trial of an unevaluated model must be declared (MOMO-US-209 AC4).
  expect(
    loadConfig({ ...developer, MOMO_INTENT_MODEL: 'qwen3:8b', MOMO_UNDERSTAND_TRIAL: 'true' }).local?.intent?.trial
  ).toBe(true);
  expect(config.local?.preferOpenai).toBe(true);
  expect(config.local?.openai).toBeDefined();
});

test.each([
  ['a missing database', { MOMO_SYNTHETIC: 'true' }],
  ['an unknown channel value', { ...developer, MOMO_SPEECH: 'on' }],
  ['an unknown trial value', { ...developer, MOMO_UNDERSTAND_TRIAL: 'yes' }],
  ['an unknown evaluation', { ...developer, MOMO_EVALUATION: 'memory' }],
  ['a model tag with spaces', { ...developer, MOMO_OLLAMA_MODEL: 'qwen3 8b' }],
  ['a pool of zero', { ...base, DATABASE_POOL_MAX: '0' }]
])('startup fails on %s', (_name, env) => {
  expect(() => loadConfig(env)).toThrow();
});

test('local microphone and speech are independently enabled only in the developer stack', () => {
  expect(loadConfig(developer).local?.input).toBe(false);
  expect(loadConfig(developer).local?.speech).toBeUndefined();
  expect(loadConfig(developer).local?.speakerModel).toBeUndefined();
  const input = loadConfig({ ...developer, MOMO_LOCAL_INPUT: 'mlx' });
  expect(input.local?.input).toBe(true);
  expect(input.local?.speech).toBeUndefined();
  expect(input.local?.speakerModel).toBeUndefined();
  expect(loadConfig({ ...developer, MOMO_LOCAL_SPEAKER_MODEL: 'campplus' }).local?.speakerModel).toBeUndefined();
  const voice = { ...developer, MOMO_LOCAL_INPUT: 'mlx', MOMO_LOCAL_SPEAKER_MODEL: 'campplus' };
  for (const nonDev of [
    { MOMO_LOCAL_PROJECT: 'lab' },
    { MOMO_EVALUATION: 'review' },
    { MOMO_ADMISSION_REGION: 'SG' }
  ]) {
    expect(loadConfig({ ...voice, ...nonDev }).local).toBeUndefined();
  }
  const campplus = loadConfig({ ...developer, MOMO_LOCAL_INPUT: 'mlx', MOMO_LOCAL_SPEAKER_MODEL: 'campplus' });
  expect(campplus.local?.speakerModel).toBe('campplus');
  const eres2net = loadConfig({ ...developer, MOMO_LOCAL_INPUT: 'mlx', MOMO_LOCAL_SPEAKER_MODEL: 'eres2netv2' });
  expect(eres2net.local?.speakerModel).toBe('eres2netv2');
  expect(() => loadConfig({ ...developer, MOMO_LOCAL_SPEAKER_MODEL: 'remote' })).toThrow();
  const output = loadConfig({ ...developer, MOMO_LOCAL_SPEECH: '1.7b' });
  expect(output.local?.input).toBe(false);
  expect(output.local?.speech).toBe('1.7b');
  expect(output.synthetic?.channels.speech).toBe(false);
  expect(
    loadConfig({ ...developer, MOMO_LOCAL_INPUT: 'mlx', MOMO_LOCAL_SPEECH: '1.7b', MOMO_EVALUATION: 'review' }).local
  ).toBeUndefined();
  expect(() => loadConfig({ ...developer, MOMO_LOCAL_INPUT: 'https://invalid.example' })).toThrow();
});
