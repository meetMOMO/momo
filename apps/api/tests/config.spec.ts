import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { expect, test } from 'vitest';
import { committedSessionKey, loadConfig } from '../dist/config.js';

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

const hosted = {
  ...base,
  MOMO_PROFILE: 'server',
  MOMO_SESSION_KEY: 'k'.repeat(32),
  MOMO_REPLY_BASE_URL: 'https://models.example/v1',
  MOMO_REPLY_API_KEY: 'reply-secret',
  MOMO_REPLY_MODEL: 'reply-model',
  MOMO_SAFETY_PROVIDER: 'local',
  MOMO_SAFETY_BASE_URL: 'http://gpu:11434',
  MOMO_SAFETY_MODEL: 'qwen3:8b',
  MOMO_OLLAMA_DIGEST: '500a1f067a9f'
};
const line = {
  MOMO_SUPPORT_PHONE: '000-0000-0000',
  MOMO_SUPPORT_SOURCE: 'test fixture',
  MOMO_SUPPORT_CHECKED: '2026-12-22'
};
function refused(env: NodeJS.ProcessEnv) {
  try {
    loadConfig(env);
  } catch (error) {
    return error as Error & { problems: string[] };
  }
  throw new Error('it started');
}

test('401.1 · 开发密钥常量和 compose.yaml 里写的一致', () => {
  const compose = readFileSync(new URL('../../../compose.yaml', import.meta.url), 'utf8');
  expect(compose).toContain(`MOMO_SESSION_KEY: \${MOMO_SESSION_KEY:-${committedSessionKey}}`);
});

test.each([
  ['', '缺 MOMO_SESSION_KEY'],
  ['k'.repeat(31), '太短'],
  [committedSessionKey, '开发密钥'],
  [` ${committedSessionKey} `, '开发密钥']
])('401.1 · 签名密钥 %j 不能启动', (key, reason) => {
  const { problems, message } = refused({ ...hosted, MOMO_SESSION_KEY: key });
  expect(problems).toEqual([expect.stringContaining(reason)]);
  if (key.trim()) expect(message).not.toContain(key.trim());
});

test('401.1 · 读不出的值和缺项、冲突一起列出，每项只报一次且不带取值', () => {
  const secret = 'do-not-print';
  const { problems, message } = refused({
    MOMO_PROFILE: 'server',
    MOMO_SESSION_KEY: secret,
    MOMO_SESSION_HOURS: secret,
    MOMO_REPLY_API_KEY: secret,
    MOMO_SYNTHETIC: 'true',
    DATABASE_POOL_MAX: secret
  });
  for (const name of [
    'DATABASE_URL',
    'DATABASE_POOL_MAX',
    'MOMO_SESSION_KEY',
    'MOMO_SESSION_HOURS',
    'MOMO_REPLY_BASE_URL',
    'MOMO_REPLY_MODEL',
    'MOMO_SYNTHETIC'
  ])
    expect(
      problems.filter(problem => problem.includes(name)),
      name
    ).toHaveLength(1);
  expect(message).not.toContain(secret);
});

test('401.1 · 冲突时只建议去掉开发开关，不会让人关掉服务器模式', () => {
  const { problems } = refused({ ...hosted, MOMO_SYNTHETIC: 'true' });
  expect(problems).toEqual([expect.stringContaining('请去掉 MOMO_SYNTHETIC')]);
});

test('401.1 · 填错的值都有中文说明', () => {
  const { problems } = refused({ ...hosted, PORT: 'abc', MOMO_BUILD: 'a b', MOMO_CHAT_PROVIDER: 'claude' });
  expect(problems).toHaveLength(3);
  for (const problem of problems) expect(problem).toMatch(/^(?:PORT|MOMO_BUILD|MOMO_CHAT_PROVIDER)：填的值不对/);
});

test('服务器模板给调试和邀请内测使用同一组自托管模型，意图识别按 209 验收', () => {
  const template = parseEnv(readFileSync(new URL('../../../deploy/server/.env.example', import.meta.url), 'utf8'));
  const { server } = loadConfig({
    ...base,
    ...template,
    MOMO_PROFILE: 'server',
    MOMO_SESSION_KEY: hosted.MOMO_SESSION_KEY,
    MOMO_REPLY_BASE_URL: hosted.MOMO_REPLY_BASE_URL,
    MOMO_REPLY_API_KEY: hosted.MOMO_REPLY_API_KEY
  });
  expect(server?.models.reply.model).toBe('qwen-plus-character');
  expect(server?.checks).toBe(false);
  expect(server?.models.safety?.own).toEqual({
    origin: 'http://127.0.0.1:11434',
    model: 'qwen3:8b',
    digest: '500a1f067a9f',
    keepAlive: -1
  });
  expect(server?.intent).toEqual({ model: 'qwen3:8b', timeoutMs: 300, trial: false });
  // Recordings go nowhere until the operator says where.
  expect(server?.transcription).toBeUndefined();
  // Declared on purpose, never by default.
  const trial = { ...hosted, MOMO_INTENT_MODEL: 'qwen3:8b', MOMO_UNDERSTAND_TRIAL: 'true' };
  expect(loadConfig(trial).server?.intent?.trial).toBe(true);
  expect(loadConfig(hosted).server?.intent).toBeUndefined();
  expect(loadConfig(hosted).server?.transcription).toBeUndefined();
});

test('旧的外部检查设置不能启动服务器，开发栈仍可单独试验', () => {
  const external = {
    MOMO_SAFETY_PROVIDER: 'external',
    MOMO_SAFETY_BASE_URL: 'https://models.example/v1',
    MOMO_SAFETY_API_KEY: 'safety-secret',
    MOMO_SAFETY_MODEL: 'safety-model'
  };
  expect(refused({ ...hosted, ...external }).message).toContain('只能填 local（用自己的千问检查）或 off');
  expect(loadConfig({ ...developer, ...external }).local?.models.safety).toHaveProperty('external');
});

test('转写地址在内网就是自己的服务，写错时不启动，地址不出现在错误里', () => {
  const read = (env: object) => loadConfig({ ...hosted, ...env }).server?.transcription;
  expect(read({})).toBeUndefined();
  // The template names a model. That alone opens nothing.
  expect(read({ MOMO_ASR_MODEL: 'qwen3-asr-flash' })).toBeUndefined();
  const own = { MOMO_ASR_BASE_URL: 'http://asr:4876/', MOMO_ASR_MODEL: 'qwen3-asr-flash', MOMO_ASR_API_KEY: 'unused' };
  expect(read(own)).toEqual({ own: 'http://asr:4876' });
  for (const address of ['http://gpu:4876/v1', 'http://user:secret@gpu', 'http://gpu?key=secret']) {
    const { message } = refused({ ...hosted, MOMO_ASR_BASE_URL: address });
    expect(message).toContain('MOMO_ASR_BASE_URL');
    expect(message).not.toContain(address);
    expect(message).not.toContain('secret');
  }
});

test('D-23 · 录音发给外部服务要地址、密钥和模型名都填，缺一项不启动', () => {
  const outside = {
    MOMO_ASR_BASE_URL: 'https://space.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',
    MOMO_ASR_API_KEY: 'recording-secret',
    MOMO_ASR_MODEL: 'qwen3-asr-flash'
  };
  expect(loadConfig({ ...hosted, ...outside }).server?.transcription).toEqual({
    external: { baseUrl: outside.MOMO_ASR_BASE_URL, apiKey: 'recording-secret', model: 'qwen3-asr-flash' }
  });
  for (const name of Object.keys(outside)) {
    const { problems, message } = refused({ ...hosted, ...outside, [name]: '' });
    expect(problems).toEqual([expect.stringContaining(`语音识别缺 ${name}`)]);
    expect(message).not.toContain('recording-secret');
  }
  for (const address of ['http://asr.example.com/v1', outside.MOMO_ASR_BASE_URL + '/chat/completions']) {
    const { problems, message } = refused({ ...hosted, ...outside, MOMO_ASR_BASE_URL: address });
    expect(problems).toEqual([expect.stringContaining('语音识别的 MOMO_ASR_BASE_URL')]);
    expect(message).not.toContain(address);
  }
});

test.each(['https://ollama.example.com', 'http://8.8.8.8:11434', 'https://dashscope.aliyuncs.com/compatible-mode/v1'])(
  '408.2 · 自己的千问填了公网地址 %s 不能启动',
  address => {
    const { problems, message } = refused({
      ...hosted,
      MOMO_SAFETY_PROVIDER: 'local',
      MOMO_SAFETY_BASE_URL: address,
      MOMO_SAFETY_MODEL: 'qwen3:8b'
    });
    expect(problems).toEqual([expect.stringMatching(/^安全检查的 MOMO_SAFETY_BASE_URL 是公网地址/)]);
    expect(message).not.toContain(address);
  }
);

test('401.2 · 服务器配置只开真实聊天，开发聊天和合成账号都不挂载', () => {
  const config = loadConfig({ ...hosted, MOMO_LOCAL_PROJECT: 'momo', MOMO_CHAT_PROVIDER: 'openai' });
  expect(config.server).toBeDefined();
  expect(config.synthetic).toBeUndefined();
  expect(config.local).toBeUndefined();
  expect(loadConfig(developer).server).toBeUndefined();
});

test('401.3 · 登录默认闲置 7 天、最长 30 天，可改，闲置不能长过最长', () => {
  const hour = 3_600_000;
  expect(loadConfig(hosted).server?.session).toMatchObject({ idleMs: 7 * 24 * hour, maxMs: 30 * 24 * hour });
  expect(loadConfig({ ...hosted, MOMO_SESSION_HOURS: '2', MOMO_SESSION_MAX_HOURS: '5' }).server?.session).toMatchObject(
    { idleMs: 2 * hour, maxMs: 5 * hour }
  );
  expect(refused({ ...hosted, MOMO_SESSION_HOURS: '6', MOMO_SESSION_MAX_HOURS: '5' }).problems).toEqual([
    expect.stringContaining('MOMO_SESSION_HOURS')
  ]);
  for (const hours of ['0', '1.5', '2161', '-1'])
    expect(refused({ ...hosted, MOMO_SESSION_HOURS: hours }).message).toContain('MOMO_SESSION_HOURS');
});

test('401.7 · 号码只在地区、来源和核对日期都填了时生效，去掉后只剩地区', () => {
  expect(loadConfig(hosted).server?.support).toBeUndefined();
  expect(loadConfig({ ...hosted, MOMO_SUPPORT_REGION: 'CN' }).server?.support).toEqual({
    region: 'CN',
    line: undefined
  });
  expect(loadConfig({ ...hosted, ...line, MOMO_SUPPORT_REGION: 'CN' }).server?.support?.line).toEqual({
    phone: '000-0000-0000',
    source: 'test fixture',
    checked: '2026-12-22'
  });
});

test.each([
  ['MOMO_SUPPORT_REGION', ''],
  ['MOMO_SUPPORT_REGION', 'China'],
  ['MOMO_SUPPORT_PHONE', ''],
  ['MOMO_SUPPORT_PHONE', 'call us'],
  ['MOMO_SUPPORT_SOURCE', ''],
  ['MOMO_SUPPORT_CHECKED', ''],
  ['MOMO_SUPPORT_CHECKED', 'last week'],
  // A typo in the year would present an unchecked number as checked.
  ['MOMO_SUPPORT_CHECKED', '2099-01-01']
])('401.7 · 配号码时 %s 为 %j 就不启动', (name, value) => {
  const { problems } = refused({ ...hosted, ...line, MOMO_SUPPORT_REGION: 'CN', [name]: value });
  expect(problems).toEqual([expect.stringContaining(name)]);
});

test('404 · 网站备案号照填的样子交给网页，不填就没有', () => {
  const filing = (more: object) => loadConfig({ ...hosted, ...more }).server?.filing;
  expect(filing({})).toBeUndefined();
  expect(filing({ MOMO_ICP_FILING: ' ', MOMO_POLICE_FILING: '' })).toBeUndefined();
  for (const icp of ['京ICP备00000000号', '粤ICP备0000000000号-12'])
    expect(filing({ MOMO_ICP_FILING: icp })).toEqual({ icp, police: undefined });
  for (const police of ['京公网安备00000000000000号', '京公网安备 00000000000000号'])
    expect(filing({ MOMO_ICP_FILING: ' 京ICP备00000000号-1 ', MOMO_POLICE_FILING: police })).toEqual({
      icp: '京ICP备00000000号-1',
      police
    });
});

test.each([
  ['MOMO_ICP_FILING', '00000000'],
  ['MOMO_ICP_FILING', 'ICP备00000000号'],
  ['MOMO_ICP_FILING', '京ICP备00000000号-1 <a href="https://momo.example">'],
  // The number of the app's own filing is not the site's.
  ['MOMO_ICP_FILING', '京ICP备00000000号-1A'],
  ['MOMO_POLICE_FILING', '京ICP备00000000号-1'],
  ['MOMO_POLICE_FILING', '京公网安备0000号']
])('404 · 备案号 %s 写成 %j 就不启动', (name, value) => {
  const { problems } = refused({ ...hosted, [name]: value });
  expect(problems).toEqual([expect.stringContaining(name)]);
  expect(problems[0]).toMatch(/例如 京/);
});

const speech = {
  MINIMAX_BASE_URL: 'https://api.minimax.cn/v1',
  MINIMAX_API_KEY: 'speech-secret',
  MINIMAX_TTS_MODEL: 'speech-test-turbo',
  MINIMAX_VOICE_1: 'Chinese (Mandarin)_Warm_Bestie',
  MINIMAX_VOICE_2: 'voice-two',
  MINIMAX_DAILY_CHARS: '20000'
};
test('406.1 · 六项齐全才开朗读，缺任一项都照常启动并列出缺的', () => {
  const step = {
    baseUrl: speech.MINIMAX_BASE_URL,
    apiKey: speech.MINIMAX_API_KEY,
    model: speech.MINIMAX_TTS_MODEL,
    voices: [speech.MINIMAX_VOICE_1, speech.MINIMAX_VOICE_2],
    dailyCharacters: 20000
  };
  const off = { missing: [] };
  expect(loadConfig({ ...hosted, ...speech }).server?.speech).toEqual({ minimax: { missing: [], step }, aliyun: off });
  expect(loadConfig({ ...developer, ...speech }).local?.externalSpeech).toEqual({
    minimax: { missing: [], step },
    aliyun: off
  });
  expect(loadConfig(hosted).server?.speech).toEqual({ minimax: off, aliyun: off });
  for (const name of Object.keys(speech))
    expect(loadConfig({ ...hosted, ...speech, [name]: ' ' }).server?.speech.minimax, name).toEqual({ missing: [name] });
});

const bailian = {
  BAILIAN_TTS_BASE_URL: 'https://space.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',
  BAILIAN_TTS_API_KEY: 'bailian-secret',
  BAILIAN_TTS_DAILY_CHARS: '30000'
};
test('411.1 · 百炼的三项齐全才有它的音色，缺一项照常启动，和 MiniMax 各开各的', () => {
  const step = {
    baseUrl: bailian.BAILIAN_TTS_BASE_URL,
    apiKey: bailian.BAILIAN_TTS_API_KEY,
    dailyCharacters: 30000
  };
  const only = loadConfig({ ...hosted, ...bailian }).server?.speech;
  expect(only).toEqual({ minimax: { missing: [] }, aliyun: { missing: [], step } });
  const both = loadConfig({ ...hosted, ...speech, ...bailian }).server?.speech;
  expect([both?.minimax.step?.model, both?.aliyun.step]).toEqual([speech.MINIMAX_TTS_MODEL, step]);
  for (const name of Object.keys(bailian)) {
    const { minimax, aliyun } = loadConfig({ ...hosted, ...speech, ...bailian, [name]: '' }).server!.speech;
    expect([aliyun, !!minimax.step], name).toEqual([{ missing: [name] }, true]);
  }
});
test.each([
  ['BAILIAN_TTS_BASE_URL', 'http://space.cn-beijing.maas.aliyuncs.com/api/v1', '要用 https'],
  ['BAILIAN_TTS_BASE_URL', 'https://do-not-print.example/api/v1', '不是百炼的地址'],
  ['BAILIAN_TTS_BASE_URL', 'https://me:do-not-print@space.aliyuncs.com', '不是可用的地址'],
  ['BAILIAN_TTS_API_KEY', 'do-not-print 密钥', '里有空格或中文'],
  ['BAILIAN_TTS_DAILY_CHARS', '1.5', '要填大于 0 的整数']
])('411.1 · %s 填成 %j 时启动报错，指出这一项，不回显内容', (name, value, reason) => {
  const { problems, message } = refused({ ...hosted, ...bailian, [name]: value });
  expect(problems).toEqual([expect.stringContaining(name)]);
  expect(problems[0]).toContain(reason);
  expect(message).not.toContain('do-not-print');
});

const p8 = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'pem', type: 'pkcs8' });
const apple = {
  MOMO_APPLE_TEAM_ID: 'TEAM123456',
  MOMO_APPLE_KEY_ID: 'KEY1234567',
  MOMO_APPLE_PRIVATE_KEY: String(p8).trim().split('\n').slice(1, -1).join('')
};
test('615.9 · Apple 登录三项都不填就是不开；填齐了才开，少一项就不启动，说出少哪一项', () => {
  expect(loadConfig(hosted).server?.apple).toBeUndefined();
  expect(loadConfig({ ...hosted, ...apple }).server?.apple).toEqual({
    team: apple.MOMO_APPLE_TEAM_ID,
    keyId: apple.MOMO_APPLE_KEY_ID,
    key: apple.MOMO_APPLE_PRIVATE_KEY
  });
  for (const name of Object.keys(apple))
    expect(refused({ ...hosted, ...apple, [name]: ' ' }).problems, name).toEqual([
      expect.stringContaining(`缺 ${name}`)
    ]);
});
test.each([
  ['MOMO_APPLE_TEAM_ID', 'do-not-print', '10 位'],
  ['MOMO_APPLE_KEY_ID', 'key1234567', '10 位'],
  ['MOMO_APPLE_PRIVATE_KEY', '-----BEGIN PRIVATE KEY-----', '.p8'],
  ['MOMO_APPLE_PRIVATE_KEY', 'do-not-print', '.p8']
])('615.9 · %s 填成 %j 时启动报错，不回显内容', (name, value, reason) => {
  const { problems, message } = refused({ ...hosted, ...apple, [name]: value });
  expect(problems).toEqual([expect.stringContaining(name)]);
  expect(problems[0]).toContain(reason);
  expect(message).not.toContain('do-not-print');
});

test.each([
  ['MINIMAX_BASE_URL', 'http://api.minimax.cn/v1', '要用 https'],
  ['MINIMAX_BASE_URL', 'https://api.minimax.cn', '要写到 /v1 为止'],
  ['MINIMAX_BASE_URL', 'https://api.minimax.cn/v1/t2a_v2', '要写到 /v1 为止'],
  ['MINIMAX_BASE_URL', 'https://me:do-not-print@api.minimax.cn/v1', '不是可用的地址'],
  ['MINIMAX_API_KEY', 'do-not-print 密钥', '里有空格或中文'],
  ['MINIMAX_TTS_MODEL', 'do-not-print/model', '里有不能用的字符'],
  ['MINIMAX_DAILY_CHARS', '0', '要填大于 0 的整数'],
  ['MINIMAX_DAILY_CHARS', 'do-not-print', '要填大于 0 的整数']
])('406.1 · %s 填成 %j 时启动报错，指出这一项，不回显内容', (name, value, reason) => {
  const { problems, message } = refused({ ...hosted, ...speech, [name]: value });
  expect(problems).toHaveLength(1);
  expect(problems[0]).toContain(name);
  expect(problems[0]).toContain(reason);
  expect(message).not.toContain('do-not-print');
});

test('406 · 本机朗读和外部朗读不能同时打开', () => {
  const both = { ...developer, ...speech, MOMO_LOCAL_SPEECH: '1.7b' };
  expect(refused(both).problems).toEqual([expect.stringContaining('只能开一个')]);
  expect(refused({ ...developer, ...bailian, MOMO_LOCAL_SPEECH: '1.7b' }).problems).toEqual([
    expect.stringContaining('只能开一个')
  ]);
  expect(loadConfig({ ...both, MINIMAX_API_KEY: '' }).local?.speech).toBe('1.7b');
});

test('403.3 · 服务器必须写明千问的指纹，保留时间默认一直保留', () => {
  expect(refused({ ...hosted, MOMO_OLLAMA_DIGEST: '' }).problems).toEqual([
    expect.stringContaining('缺 MOMO_OLLAMA_DIGEST')
  ]);
  expect(refused({ ...hosted, MOMO_OLLAMA_DIGEST: 'latest' }).problems).toEqual([
    expect.stringContaining('MOMO_OLLAMA_DIGEST：要填 ollama list')
  ]);
  expect(refused({ ...hosted, MOMO_OLLAMA_KEEP_ALIVE: 'forever' }).problems).toEqual([
    expect.stringContaining('MOMO_OLLAMA_KEEP_ALIVE')
  ]);
  const own = (env: NodeJS.ProcessEnv) => loadConfig({ ...hosted, ...env }).server?.models.safety?.own;
  expect(own({})).toMatchObject({ digest: '500a1f067a9f', keepAlive: -1 });
  expect(own({ MOMO_OLLAMA_KEEP_ALIVE: '30m' })?.keepAlive).toBe('30m');
});

test('403 · 服务器默认不做安全检查，填 local 才打开；填错时不启动，不会悄悄当成关闭', () => {
  const bare = Object.fromEntries(Object.entries(hosted).filter(([name]) => !/SAFETY|OLLAMA/.test(name)));
  expect(loadConfig(hosted).server?.checks).toBe(true);
  for (const value of [undefined, '', 'off']) {
    const { server } = loadConfig({ ...bare, MOMO_SAFETY_PROVIDER: value });
    expect(server?.checks).toBe(false);
    expect(server?.models.safety).toBeUndefined();
  }
  expect(refused({ ...hosted, MOMO_SAFETY_PROVIDER: 'locl' }).problems).toEqual([
    expect.stringContaining('MOMO_SAFETY_PROVIDER：只能填')
  ]);
  // Turned on, it needs all of its settings again.
  const { problems } = refused({ ...bare, MOMO_SAFETY_PROVIDER: 'local' });
  for (const name of ['MOMO_SAFETY_BASE_URL', 'MOMO_SAFETY_MODEL', 'MOMO_OLLAMA_DIGEST'])
    expect(problems.join('\n')).toContain(name);
  expect(refused({ ...developer, MOMO_SAFETY_PROVIDER: 'off' }).problems).toEqual([
    expect.stringContaining('只用于服务器模式')
  ]);
});

// MOMO-US-308: off unless the operator turns it on, on a server and on a developer's machine alike.
test('speaking first is off by default', () => {
  expect(loadConfig(developer).local?.speakFirst).toBe(false);
  expect(loadConfig({ ...developer, MOMO_SPEAK_FIRST: '' }).local?.speakFirst).toBe(false);
  expect(loadConfig({ ...developer, MOMO_SPEAK_FIRST: 'on' }).local?.speakFirst).toBe(true);
  expect(() => loadConfig({ ...developer, MOMO_SPEAK_FIRST: 'true' })).toThrow();
});
