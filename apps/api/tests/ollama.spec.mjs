import { afterEach, expect, test, vi } from 'vitest';
import { model, modelStatus, ollamaProvider as provider } from '../dist/chat/ollama.js';

const url = 'http://host.docker.internal:11434/api';
const signal = new AbortController().signal;
const prompt = {
  tone: 'gentle',
  context: ['你提到的现居地是苏州。'],
  history: [{ input: '开场', reply: '上轮' }],
  input: '继续'
};
const answer = content => ({
  model,
  done: true,
  done_reason: 'stop',
  message: { role: 'assistant', content, thinking: '不应交付' }
});
afterEach(() => vi.unstubAllGlobals());

test('固定接收方，历史成对，关闭思考和流式交付，审核只收到待审正文', async () => {
  const calls = [];
  vi.stubGlobal('fetch', async (path, options) => {
    expect(path).toBe(`${url}/chat`);
    expect(options.signal).toBe(signal);
    expect(options.redirect).toBe('error');
    const body = JSON.parse(options.body);
    calls.push(body);
    return Response.json(answer(body.format ? '{"approved":true}' : ' 回答 '));
  });
  const draft = await provider.generate(prompt, 'private-id', signal);
  expect(draft).toBe('回答');
  expect(await provider.review(draft, 'private-id', signal)).toBe(true);
  expect(calls[0]).toMatchObject({
    model: 'qwen3:8b',
    stream: false,
    think: false,
    messages: [
      { role: 'system', content: expect.stringContaining('苏州') },
      { role: 'user', content: '开场' },
      { role: 'assistant', content: '上轮' },
      { role: 'user', content: '继续' }
    ]
  });
  expect(calls[1].messages.slice(1)).toEqual([{ role: 'user', content: draft }]);
  expect(JSON.stringify(calls)).not.toContain('private-id');
});

test.each([
  undefined,
  { name: 'different', size: 9000 },
  { name: model, size: 0 },
  { name: model, size: 1, remote_host: 'cloud' }
])('不可用或非本地模型时拒绝发送 %j', async entry => {
  vi.stubGlobal('fetch', async (path, options) => {
    expect(path).toBe(`${url}/tags`);
    expect(options.redirect).toBe('error');
    if (!entry) throw new Error('offline');
    return Response.json({ models: [entry] });
  });
  expect((await modelStatus()).state).toBe(entry ? 'missing' : 'offline');
  await expect(provider.preflight(signal)).rejects.toThrow('unavailable');
});

test.each([
  answer(' '),
  answer('<think>推理</think>'),
  { ...answer('片段'), done: false },
  { ...answer('片段'), done_reason: 'length' },
  { ...answer('回答'), model: 'different' }
])('拒绝未完成或错配的模型回复 %#', async response => {
  vi.stubGlobal('fetch', async () => Response.json(response));
  await expect(provider.generate(prompt, 'id', signal)).rejects.toThrow('incomplete');
});

test('审核严格拒绝不合规或非布尔结果，本机不报告人工接收', async () => {
  const fetch = vi.fn(async () => Response.json(answer('{"approved":"true"}')));
  vi.stubGlobal('fetch', fetch);
  expect(await provider.review('你只能依赖我', 'id', signal)).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
  await expect(provider.review('待审核', 'id', signal)).rejects.toThrow();
  await expect(provider.escalate('id', signal)).rejects.toThrow();
});

test('智能体与用户资料分开，身份追问不交付错误称呼', async () => {
  const agent = { name: '松果', description: '阅读搭档', style: '简短亲切' };
  const calls = [];
  vi.stubGlobal('fetch', async (_path, options) => {
    calls.push(JSON.parse(options.body).messages);
    return Response.json(answer('你叫小张。'));
  });
  const ask = (input, userName) => provider.generate({ ...prompt, agent, userName, input }, 'id', signal);
  expect(await ask('我叫什么', '柚宁')).toBe('你叫柚宁。');
  expect(calls[0][0].content).toMatch(/松果.*阅读搭档.*简短亲切.*柚宁/s);
  expect(await ask('我叫什么名字？', null)).toContain('还不知道');
  expect(await ask('你叫什么名字？')).toContain('我叫松果');
  expect(await ask('请帮我写个故事，主角叫小张')).toBe('你叫小张。');
});
