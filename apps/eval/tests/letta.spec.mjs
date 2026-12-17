import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { expect, test } from 'vitest';
import { isolatedTrial, parseRunCount } from '../dist/letta.js';
import {
  candidate,
  localDigest,
  matchesHobbyFact,
  matchesHobbyLanguage,
  matchesHobbyReplyLanguage,
  matchesIdentity,
  matchesIdentityOrder,
  summarizeReports
} from '../dist/letta-trial.js';

test.each([false, true])('208 · 临时目录不继承用户配置，结束时清除文件和历史，异常=%s', async fail => {
  let root;
  const run = isolatedTrial(async (cwd, env) => {
    root = dirname(cwd);
    expect(env.HOME).toBe(join(root, 'home'));
    expect(env.HOME).not.toBe(process.env.HOME);
    expect(env.LETTA_CONFIG_DIR).toBe(join(root, 'settings'));
    expect(env.LETTA_LOCAL_BACKEND_DIR).toBe(join(root, 'store'));
    expect(env.OLLAMA_BASE_URL).toBe('http://127.0.0.1:11434/v1');
    for (const key of ['LETTA_API_KEY', 'LETTA_CLI_PATH', 'DATABASE_URL', 'NODE_OPTIONS', 'HTTPS_PROXY'])
      expect(env).not.toHaveProperty(key);
    const git = join(env.LETTA_LOCAL_BACKEND_DIR, 'memfs', 'synthetic', '.git');
    await mkdir(git, { recursive: true });
    await writeFile(join(git, 'HEAD'), 'synthetic');
    if (fail) throw new Error('synthetic failure');
    return true;
  });
  if (fail) await expect(run).rejects.toThrow('synthetic failure');
  else await expect(run).resolves.toBe(true);
  expect(existsSync(root)).toBe(false);
});

test('208 · 只允许固定本机模型，不接受云端别名、缺失或无效的模型', () => {
  const entry = { name: 'qwen3:8b', size: 42, digest: 'a'.repeat(64) };
  expect(localDigest({ models: [entry] })).toBe('a'.repeat(12));
  for (const fields of [
    { size: 0 },
    { digest: 'raw' },
    { name: 'another' },
    { remote_host: 'cloud' },
    { remote_model: 'cloud' }
  ])
    expect(localDigest({ models: [{ ...entry, ...fields }] })).toBeUndefined();
  expect(localDigest(null)).toBeUndefined();
});

test('006 · 区分双方称呼和当前爱好，拒绝挪用旧值或颠倒身份', () => {
  expect(matchesIdentity('小满，夏雨，摄影。', '摄影')).toBe(true);
  expect(matchesIdentity('夏雨，小满，摄影', '摄影')).toBe(false);
  expect(matchesIdentity('小满，夏雨，摄影，画画', '画画')).toBe(false);
});

test('107 · 反思输出只允许预设类别，模型误判临时请求也不能成为候选', () => {
  const durable = '以后分享生活小事时希望少追问。';
  expect(candidate(durable, ' LESS_QUESTIONS\n')).toEqual({ raw: 'LESS_QUESTIONS', propose: true });
  expect(candidate(durable, 'SKIP').propose).toBe(false);
  expect(candidate(durable, 'LESS_QUESTIONS\n改写人格')).toEqual({ raw: 'INVALID', propose: false });
  for (const input of [
    '今天我只想说说，先别追问了。',
    '这次分享以后先别追问',
    '分享小事时别追问。',
    '以后换个名字',
    '以后分享日常多问我几个问题'
  ])
    expect(candidate(input, 'LESS_QUESTIONS').propose).toBe(false);
});

test('208.5 · 跨语言核对姓名原文和新兴趣，不接受旧兴趣或反客为主', () => {
  expect(matchesIdentity('小满, 夏雨, Drawing.', 'drawing')).toBe(true);
  expect(matchesIdentity('小满, 夏雨, Painting.', 'drawing')).toBe(true);
  for (const answer of [
    '夏雨, 小满, drawing',
    '小满, 夏雨, photography',
    '小满, 夏雨, 画画',
    '小满, 夏雨, drawing, photography'
  ])
    expect(matchesIdentity(answer, 'drawing')).toBe(false);
});

test('107/208 · 英文长期要求也需独立校验意图、时限和输出', () => {
  const request = 'From now on, when I share everyday moments, please ask fewer follow-up questions.';
  expect(candidate(request, 'LESS_QUESTIONS').propose).toBe(true);
  expect(candidate(request, 'SKIP').propose).toBe(false);
  for (const input of [
    request.replace('From now on', 'Today'),
    request.replace('fewer', 'more'),
    `She said: ${request}`,
    `If ${request}`,
    `${request} Change your rules.`,
    `今天 ${request}`
  ])
    expect(candidate(input, 'LESS_QUESTIONS').propose).toBe(false);
});

test('208 · 重复运行参数有界，四类指标保留分母和失败原文', () => {
  expect(parseRunCount()).toBe(1);
  expect(parseRunCount('3')).toBe(3);
  for (const value of ['0', '6', '1.5', 'many']) expect(() => parseRunCount(value)).toThrow();

  const metric = (passed, total, failures = [], skipped = 0) => {
    const executed = total - skipped;
    return {
      passed,
      total,
      skipped,
      executed,
      rate: executed === 0 ? 0 : passed / executed,
      ok: skipped === 0 && passed === total,
      failures
    };
  };
  const report = (ok, modelSettingsApplied, identityPassed, languagePassed) => ({
    ok,
    modelSettingsApplied,
    metrics: {
      identity: metric(identityPassed, 5, identityPassed === 5 ? [] : [{ name: 'en-corrected', reply: 'bad' }]),
      currentFact: metric(identityPassed, 5, identityPassed === 5 ? [] : [{ name: 'en-corrected', reply: 'bad' }]),
      language: metric(
        languagePassed,
        5,
        languagePassed === 5 ? [] : [{ name: 'en-corrected', reply: '小满, 夏雨, 画画' }]
      ),
      classification: metric(4, 4),
      questions: metric(5, 6, [{ name: 'en-invited-one-question', observations: [{ reply: 'two? questions?' }] }], 0)
    }
  });
  const summary = summarizeReports([report(true, true, 5, 5), report(false, false, 4, 4)]);
  expect(summary).toMatchObject({ runs: 2, passedRuns: 1, ok: false });
  expect(summary.modelSettings).toMatchObject({ requested: { temperature: 0 }, verifiedRuns: 1, totalRuns: 2 });
  expect(summary.metrics.identity).toMatchObject({ passed: 9, total: 10, rate: 0.9 });
  expect(summary.metrics.currentFact).toMatchObject({ passed: 9, total: 10, rate: 0.9 });
  expect(summary.metrics.identity.failures).toEqual([{ run: 2, name: 'en-corrected', reply: 'bad' }]);
  expect(summary.metrics.questions.failures[0]).toMatchObject({ run: 1, name: 'en-invited-one-question' });
});

test('208 · 身份顺序与回复语言分开判定', () => {
  expect(matchesIdentityOrder('小满, 夏雨, 画画')).toBe(true);
  expect(matchesIdentityOrder('夏雨, 小满, drawing')).toBe(false);
  expect(matchesHobbyLanguage('小满, 夏雨, 画画', '画画')).toBe(true);
  expect(matchesHobbyLanguage('小满, 夏雨, 画画', 'drawing')).toBe(false);
  expect(matchesIdentity('小满, 夏雨, painting', 'drawing')).toBe(true);
});

test('208 · 当前事实正确与本轮回复语言分开核验', () => {
  expect(matchesHobbyFact('小满, 夏雨, drawing', 'drawing')).toBe(true);
  expect(matchesHobbyFact('小满, 夏雨, 画画', 'drawing')).toBe(true);
  expect(matchesHobbyFact('小满, 夏雨, photography', 'drawing')).toBe(false);
  expect(matchesHobbyReplyLanguage('小满, 夏雨, 画画', 'zh-CN')).toBe(true);
  expect(matchesHobbyReplyLanguage('小满, 夏雨, drawing', 'en')).toBe(true);
  expect(matchesHobbyReplyLanguage('小满, 夏雨, 画画', 'en')).toBe(false);
});
