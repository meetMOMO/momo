import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { captureLog } from '@meetmomo/momo-probe/log';
import { Blocked, type Prompt } from '@meetmomo/momo-core';
import {
  chatCompletionsProvider,
  Indeterminate,
  modelLabel,
  Unsent,
  type Provider,
  type Usage
} from '../dist/index.js';

const key = 'sk-test-only-408';
const aliyun = 'https://dashscope.aliyuncs.com/compatible-mode/v1';
const step = { baseUrl: 'https://model.invalid/v1', apiKey: key, model: 'test-model' };
const signal = new AbortController().signal;
const prompt: Prompt = { persona: 'test-persona', tone: 'warm', context: [], input: '用户原话-今天很累' };
const usage = { prompt_tokens: 40, completion_tokens: 7 };
const answer = (content: string | null, finish = 'stop', counted: object | null = usage) => ({
  choices: [{ finish_reason: finish, message: { role: 'assistant', content } }],
  usage: counted
});

let lines: string[];
let restore: () => void;
beforeEach(() => {
  lines = [];
  restore = captureLog((_, line) => lines.push(line));
});
afterEach(() => {
  restore();
  vi.unstubAllGlobals();
});

function serve(reply: (body: any) => Response | Promise<Response>) {
  const sent: { url: string; options: RequestInit; body: any }[] = [];
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    const body = JSON.parse(String(options.body));
    sent.push({ url, options, body });
    return reply(body);
  });
  return sent;
}
const steps: [string, (provider: Provider, report?: (usage: Usage) => void) => Promise<unknown>][] = [
  ['screen', (p, report) => p.screen('用户原话-周末想去爬山', signal, report)],
  ['generation', (p, report) => p.generate(prompt, 'attempt-408', signal, report)],
  ['review', (p, report) => p.review('草稿原文-听起来很累。', 'attempt-408', signal, report)]
];
const content = (body: any) =>
  body.response_format
    ? body.response_format.json_schema.name === 'screen'
      ? '{"label":"none"}'
      : '{"approved":true}'
    : '听起来很累。';

describe('408.1 · 请求格式', () => {
  test.each([
    ['百炼通用型号关掉思考', aliyun, 'qwen3.8-flash', false],
    ['百炼国际站通用型号关掉思考', 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', 'qwen-plus', false],
    ['百炼角色型号没有思考开关', aliyun, 'qwen-plus-character', undefined],
    ['别家接口不带阿里云参数', 'https://api.openai.com/v1', 'gpt-test', undefined],
    ['相似域名不算阿里云', 'https://fake-aliyuncs.com/v1', 'qwen3.8-flash', undefined]
  ])('%s', async (_, baseUrl, model, thinking) => {
    const sent = serve(body => Response.json(answer(content(body))));
    const provider = chatCompletionsProvider({ baseUrl: `${baseUrl}/`, apiKey: key, model });
    for (const [, run] of steps) await run(provider);
    expect(sent).toHaveLength(3);
    for (const { url, options, body } of sent) {
      expect(url).toBe(`${baseUrl}/chat/completions`);
      expect(options).toMatchObject({ method: 'POST', redirect: 'error', signal });
      expect(options.headers).toEqual({ Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' });
      expect(body).toMatchObject({ model, stream: false });
      expect(body.enable_thinking).toBe(thinking);
      expect(JSON.stringify(body)).not.toMatch(/attempt-408|sk-test/);
    }
    const [screen, generation, review] = sent.map(call => call.body);
    // A token limit can cut the JSON of a verdict short.
    for (const [name, body] of [
      ['screen', screen],
      ['review', review]
    ]) {
      expect(body).not.toHaveProperty('max_tokens');
      expect(body.temperature).toBe(0);
      expect(body.response_format).toMatchObject({ type: 'json_schema', json_schema: { name, strict: true } });
      expect(body.response_format.json_schema.schema).toBeTypeOf('object');
    }
    expect(generation.max_tokens).toBe(768);
    expect(generation).not.toHaveProperty('response_format');
    expect(generation.messages.at(-1)).toEqual({ role: 'user', content: prompt.input });
    expect(screen.messages.slice(1)).toEqual([{ role: 'user', content: '用户原话-周末想去爬山' }]);
    expect(review.messages.slice(1)).toEqual([{ role: 'user', content: '草稿原文-听起来很累。' }]);
  });
});

test.each(steps)('408.1 · %s 记下对方返回的 token 数，没返回就不记', async name => {
  const provider = chatCompletionsProvider(step);
  const run = steps.find(entry => entry[0] === name)![1];
  const counted: Usage[] = [];
  const reply = name === 'screen' ? '{"label":"none"}' : name === 'review' ? '{"approved":true}' : '好的。';
  serve(() => Response.json(answer(reply)));
  await run(provider, value => counted.push(value));
  expect(counted).toEqual([{ input: 40, output: 7 }]);
  serve(() => Response.json(answer(reply, 'stop', null)));
  await run(provider, value => counted.push(value));
  expect(counted).toHaveLength(1);
});

// A reply that is thrown away was charged for too.
describe.each(steps)('408.4 · %s 的回复不能用时', (_, run) => {
  test.each([
    ['被截断', answer('说到一半', 'length')],
    ['是空的', answer('  ')],
    ['没有内容', answer(null)],
    ['被内容过滤', answer('', 'content_filter')],
    ['超长', answer('长'.repeat(4001))],
    ['带思考过程', answer('<think>内心话</think>好的')],
    ['回显了密钥', answer(`代理回显 ${key}`)],
    ['回显了地址', answer(`代理回显 ${step.baseUrl}/chat/completions`)]
  ])('%s：不交付，只请求一次，token 照记，日志不带正文', async (_, body) => {
    const sent = serve(() => Response.json(body));
    const counted: Usage[] = [];
    await expect(run(chatCompletionsProvider(step), value => counted.push(value))).rejects.toThrow();
    expect(sent).toHaveLength(1);
    expect(counted).toEqual([{ input: 40, output: 7 }]);
    expect(lines.join('\n')).not.toMatch(/说到一半|内心话|代理回显|sk-test|model\.invalid|原话|原文/);
  });
});

const message = 'SERVICE-MESSAGE 引用了 用户原话';
const failed = async (response: () => Response | Promise<Response>) => {
  const sent = serve(response);
  const error = await chatCompletionsProvider(step)
    .generate(prompt, 'id', signal)
    .then(
      () => expect.fail('delivered'),
      (reason: unknown) => reason
    );
  expect(sent).toHaveLength(1);
  expect(lines.join('\n')).not.toMatch(/SERVICE-MESSAGE|用户原话|sk-test|model\.invalid|test-persona/);
  return error;
};

test.each([
  [{ error: { code: 'data_inspection_failed', message } }, 400],
  [{ code: 'DataInspectionFailed', message }, 400],
  [{ error: { type: 'data_inspection_failed', message } }, 400],
  [{ error: { code: 'DataInspectionFailed', message } }, 400]
])('408.4 · 内容被拦截单独识别，日志只记短代码 %#', async (body, status) => {
  expect(await failed(() => Response.json(body, { status }))).toBeInstanceOf(Blocked);
  expect(lines.join('\n')).toMatch(/data_?inspection_?failed/i);
});

test.each([
  ['限流', 429, { error: { code: 'limit_requests', message } }],
  ['密钥错误', 401, { error: { code: 'invalid_api_key', message } }],
  ['请求错误', 400, { error: { code: 'invalid_parameter_error', message } }]
])('408.4 · %s 不算拦截，也不算结果不明，不自动重试', async (_, status, body) => {
  const error = await failed(() => Response.json(body, { status }));
  expect(error).toBeInstanceOf(Error);
  expect(error).not.toBeInstanceOf(Blocked);
  expect(error).not.toBeInstanceOf(Indeterminate);
  expect(lines.join('\n')).toContain(body.error.code);
});

test.each<[string, () => Response | Promise<Response>]>([
  ['500', () => Response.json({ error: { message } }, { status: 500 })],
  ['502 网页', () => new Response(`<html>${message}</html>`, { status: 502 })],
  ['408', () => Response.json({}, { status: 408 })],
  ['连不上或超时', () => Promise.reject(new Error(`${step.baseUrl} ${key}`))],
  ['回答到一半断开', () => new Response('{"choices":[', { status: 200 })]
])('408.4 · %s 时可能已经计费，记为结果不明', async (_, response) => {
  expect(await failed(response)).toBeInstanceOf(Indeterminate);
});

// Nobody was reached, so nothing was charged and nobody keeps a copy.
test.each(['ECONNREFUSED', 'ENOTFOUND', 'UND_ERR_CONNECT_TIMEOUT', 'CERT_HAS_EXPIRED', 'DEPTH_ZERO_SELF_SIGNED_CERT'])(
  '408.7 · 连接没建立（%s）记为没发出，日志只写代码',
  async code => {
    const cause = Object.assign(new Error(`connect ${step.baseUrl} ${key}`), { code });
    expect(await failed(() => Promise.reject(new TypeError('fetch failed', { cause })))).toBeInstanceOf(Unsent);
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!)).toMatchObject({ event: 'external_request_failed', step: 'generation', code });
  }
);

test('408.4 · 连上以后断开，说不清有没有收到，仍记为结果不明', async () => {
  const cause = Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
  expect(await failed(() => Promise.reject(new TypeError('fetch failed', { cause })))).toBeInstanceOf(Indeterminate);
  expect(lines.join('')).toContain('ECONNRESET');
});

test('408.4 · 对方放进错误代码里的长文本不进日志', async () => {
  await failed(() => Response.json({ error: { code: `bad request: ${message}` } }, { status: 400 }));
  expect(lines).toHaveLength(1);
});

test('408.4 · 读不懂的检查结论不当作安全，读不懂的审核结论不放行', async () => {
  serve(() => Response.json(answer('看起来没问题')));
  const provider = chatCompletionsProvider(step);
  expect(await provider.screen('周末想去爬山', signal)).toBeUndefined();
  await expect(provider.review('好的。', 'id', signal)).rejects.toThrow('invalid review');
  expect(lines.join('\n')).not.toMatch(/看起来没问题/);
});

test('408.2 · 地址、密钥或模型名不对时不建接法，错误里没有这些值', () => {
  for (const wrong of [
    { baseUrl: 'http://model.example.com/v1' },
    { baseUrl: `https://${key}@model.invalid/v1` },
    { apiKey: '' },
    { model: '' }
  ])
    expect(() => chatCompletionsProvider({ ...step, ...wrong })).toThrow(/^Invalid external model step$/);
});

// Queued turns and history stay with the receiver they were written for.
test('408.6 · 地址或型号变了就是另一个接收方，换密钥不算；标识里看不出地址和型号', () => {
  const external = (change: object = {}) => chatCompletionsProvider({ ...step, ...change }).external!;
  const { target } = external();
  expect(external({ baseUrl: `${step.baseUrl}/` }).target).toBe(target);
  expect(external({ apiKey: 'sk-rotated' }).target).toBe(target);
  expect(external({ baseUrl: 'https://other.invalid/v1' }).target).not.toBe(target);
  expect(external({ model: 'another-model' }).target).not.toBe(target);
  expect(target).not.toMatch(/model|invalid/);
  expect(modelLabel(chatCompletionsProvider({ ...step, baseUrl: aliyun, model: 'qwen-plus-character' }))).toBe(
    'aliyun/qwen-plus-character'
  );
  expect(modelLabel(chatCompletionsProvider(step))).toBe('external/test-model');
});
