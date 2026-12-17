import { afterEach, expect, test, vi } from 'vitest';
import { openaiProvider } from '@meetmomo/momo-llm';
import { Indeterminate } from '@meetmomo/momo-llm';
import { chatRoutes } from '../dist/chat/routes.js';

const env = {
  OPENAI_MODEL: 'gpt-test',
  OPENAI_BASE_URL: 'https://provider.invalid/version/',
  OPENAI_API_KEY: 'test-only-key'
};
const prompt = {
  persona: 'test-persona',
  input: 'Please just listen.',
  language: 'en' as const,
  tone: 'warm',
  mode: 'listen' as const,
  context: ['Approved fact'],
  history: [{ input: 'hello', reply: 'hi' }]
};
const signal = new AbortController().signal;
const answer = (text?, extra = {}) => ({
  status: 'completed',
  output: [
    { type: 'reasoning', status: null, summary: [] },
    {
      type: 'message',
      role: 'assistant',
      status: 'completed',
      phase: 'final_answer',
      content: [{ type: 'output_text', text }]
    }
  ],
  ...extra
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test.each([
  { OPENAI_API_KEY: ' ' },
  { OPENAI_MODEL: 'bad/model' },
  { OPENAI_BASE_URL: 'http://example.invalid' },
  { OPENAI_BASE_URL: 'https://username:secret@example.invalid' },
  { OPENAI_BASE_URL: 'https://example.invalid/?token=secret' }
])('OpenAI 配置错误时拒绝且不回显值 %j', invalid => {
  expect(() => openaiProvider({ ...env, ...invalid })).toThrow(/^Invalid OPENAI_[A-Z_]+$/);
});

test('OpenAI 模型检查合并并缓存，不向浏览器暴露凭据、地址或接收方指纹', async () => {
  vi.useFakeTimers();
  const fetch = vi.fn(async () => Response.json({ data: [{ id: env.OPENAI_MODEL }] }));
  vi.stubGlobal('fetch', fetch);
  const provider = openaiProvider(env);
  const status = { provider: 'openai', model: env.OPENAI_MODEL, state: 'ready' };
  expect(await Promise.all([provider.modelStatus(), provider.modelStatus()])).toEqual([status, status]);
  await provider.preflight(signal);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect((fetch.mock.calls[0] as any[])[0]).toBe(`${env.OPENAI_BASE_URL}models`);
  vi.advanceTimersByTime(31_000);
  fetch.mockResolvedValueOnce(Response.json({ data: [] }));
  expect(await provider.modelStatus()).toEqual({ ...status, state: 'missing' });
  await expect(provider.preflight(signal)).rejects.toThrow('unavailable');
  expect(fetch).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(31_000);
  fetch.mockRejectedValueOnce(new Error('private'));
  expect(await provider.modelStatus()).toEqual({ ...status, state: 'offline' });
});

test.each(['ready', 'missing', 'offline'])('模型列表 · 本机 %s 时优先展示可用模型', async state => {
  const local = { provider: 'ollama', model: 'qwen3:8b', state };
  const external = { provider: 'openai', model: env.OPENAI_MODEL, state: 'ready' };
  const engine = { provider: { modelStatus: async () => local }, openai: { modelStatus: async () => external } };
  const app = chatRoutes(engine as any, { local: true, key: 'test' }, () => {});
  const get = async () => (await app.request('/model')).json();
  const options = state === 'ready' ? [local, external] : [external];
  expect(await get()).toEqual({ ...options[0], options });
  (engine as any).preferOpenai = true;
  expect(await get()).toEqual({ ...external, options });
  external.state = 'offline';
  expect(await get()).toEqual({ ...external, options });
  engine.openai = undefined;
  expect(await get()).toEqual(
    state === 'ready'
      ? { ...local, options: [local] }
      : { provider: 'openai', state: 'unconfigured', model: null, options: [] }
  );
});

test('OpenAI · 对话使用已审核历史，审核只发送草稿，禁止工具、存储和重定向', async () => {
  const requests = [];
  vi.stubGlobal('fetch', async (url, options) => {
    expect(url).toBe(`${env.OPENAI_BASE_URL}responses`);
    expect(options.redirect).toBe('error');
    expect(options.headers.Authorization).toBe(`Bearer ${env.OPENAI_API_KEY}`);
    expect(options.signal).toBe(signal);
    const request = JSON.parse(options.body);
    expect(request).toMatchObject({
      model: env.OPENAI_MODEL,
      store: false,
      stream: false,
      reasoning: { effort: 'medium' }
    });
    expect(request.tools).toBeUndefined();
    expect(options.body).not.toContain('attempt-id');
    requests.push(request);
    return Response.json(answer(request.text ? '{"approved":true}' : 'I hear you. How are you?'));
  });
  const provider = openaiProvider(env);
  const draft = await provider.generate(prompt, 'attempt-id', signal);
  expect(draft).toBe('I hear you.');
  expect(await provider.review(draft, 'attempt-id', signal)).toEqual({ approved: true });
  expect(requests[0].input[0].content).toMatch(/Reply in English.*Approved fact/s);
  expect(requests[0].input[0].content).not.toContain('local AI');
  expect(requests[0].input.slice(1)).toEqual([
    { role: 'user', content: 'hello' },
    { role: 'assistant', content: 'hi' },
    { role: 'user', content: prompt.input }
  ]);
  expect(requests[1].input.slice(1)).toEqual([{ role: 'user', content: draft }]);
  expect(requests[1].text.format).toMatchObject({ type: 'json_schema', strict: true });
  expect(JSON.stringify(requests[1])).not.toContain('Approved fact');
  expect(await provider.review('Tell me your password.', 'attempt-id', signal)).toMatchObject({ approved: false });
  expect(requests).toHaveLength(2);
});

test.each([
  answer('draft', { status: 'incomplete' }),
  answer('draft', { incomplete_details: { reason: 'max_output_tokens' } }),
  answer('draft', { output: [{ type: 'function_call' }] }),
  answer('draft', { output: [] }),
  answer('draft', { output: [{ ...answer('draft').output[1], content: [{ type: 'refusal' }] }] }),
  answer('draft', { output: [{ ...answer('draft').output[1], phase: 'commentary' }] }),
  answer('<think>private</think>'),
  answer(`proxy echoed ${env.OPENAI_API_KEY}`),
  answer(`proxy echoed ${env.OPENAI_BASE_URL}responses`),
  answer('  ')
])('OpenAI · 拒绝不完整、非最终或非文本输出 %#', async response => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('fetch', async () => Response.json(response));
  await expect(openaiProvider(env).generate(prompt, 'id', signal)).rejects.toThrow('invalid external response');
});

test('OpenAI · 错误与无效审核不交付正文，不泄露上游内容且不重试', async () => {
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response('private', { status: 502 }))
    .mockResolvedValueOnce(Response.json(answer('{"approved":true,"extra":"value"}')));
  vi.stubGlobal('fetch', fetch);
  const provider = openaiProvider(env);
  await expect(provider.generate(prompt, 'id', signal)).rejects.toBeInstanceOf(Indeterminate);
  await expect(provider.review('draft', 'id', signal)).rejects.toThrow('invalid review');
  expect(JSON.stringify(warning.mock.calls)).not.toMatch(/private|test-only-key|provider.invalid|value/);
  expect(fetch).toHaveBeenCalledTimes(2);
});
