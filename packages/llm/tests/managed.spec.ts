import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { captureLog } from '@meetmomo/momo-probe/log';
import { knownHost, managedProblem, readHosts, tryOut, type Managed } from '../dist/index.js';

// MOMO-US-511: what an operator may set up in the console, and the one request that tries it out.
const reply: Managed = { step: 'reply', adapter: 'chat', baseUrl: 'https://api.openai.com/v1', model: 'model-1' };
const speech: Managed = {
  step: 'speech',
  adapter: 'minimax',
  baseUrl: 'https://api.minimax.io/v1',
  model: 'speech-1',
  voices: ['one', 'two'],
  daily: 1000
};
let restore: () => void;
beforeEach(() => {
  restore = captureLog(() => {});
});
afterEach(() => {
  restore();
  vi.unstubAllGlobals();
});

test.each([
  ['https://dashscope.aliyuncs.com/compatible-mode/v1', true],
  ['https://dashscope-intl.aliyuncs.com/compatible-mode/v1', true],
  ['https://workspace-1.eu-central-1.maas.aliyuncs.com/v1', true],
  ['https://eu.api.openai.com/v1', true],
  // Anybody can rent a name under these.
  ['https://bucket.oss-cn-hangzhou.aliyuncs.com/v1', false],
  ['https://dashscope.aliyuncs.com.collector.example/v1', false],
  ['https://api.openai.com:8443/v1', false],
  ['https://collector.example/v1', false]
])('511.3 · %s 能不能用：%s', (address, known) => {
  expect(knownHost(address)).toBe(known);
});

test('511.3 · 服务器上能加别的域名，端口也要对', () => {
  const hosts = readHosts(' API.example.com, 127.0.0.1:9000 ');
  expect(knownHost('https://api.example.com/v1', hosts)).toBe(true);
  expect(knownHost('http://127.0.0.1:9000/v1', hosts)).toBe(true);
  expect(knownHost('http://127.0.0.1:9001/v1', hosts)).toBe(false);
  expect(readHosts('')).toEqual([]);
});

test.each<[Partial<Managed>, string | undefined]>([
  [{}, undefined],
  [{ step: 'hearing' }, undefined],
  [{ step: 'speech' }, 'adapter'],
  [{ adapter: 'other' as never }, 'adapter'],
  [{ baseUrl: 'not an address' }, 'address'],
  [{ baseUrl: 'http://api.openai.com/v1' }, 'address_https'],
  [{ baseUrl: 'https://api.openai.com/v1/chat/completions' }, 'address_endpoint'],
  [{ model: '' }, 'model'],
  [{ ...speech }, undefined],
  [{ ...speech, baseUrl: 'https://api.minimax.io' }, 'address_v1'],
  [{ ...speech, voices: ['one'] }, 'voices'],
  [{ ...speech, daily: 0 }, 'daily'],
  [{ ...speech, daily: Number.NaN }, 'daily'],
  [{ ...speech, adapter: 'bailian' }, 'address_bailian']
])('511.3 · 设置 %o 的问题是 %s', (change, problem) => {
  expect(managedProblem({ ...reply, ...change })).toBe(problem);
});

const answer = (status: number, body: unknown) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

test('511.4 · 试一句只发一次固定的话，记下用量', async () => {
  const sent = answer(200, {
    choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: '天高云淡。' } }],
    usage: { prompt_tokens: 9, completion_tokens: 5 }
  });
  vi.stubGlobal('fetch', sent);
  expect(await tryOut(reply, 'not-a-real-key')).toMatchObject({
    ok: true,
    version: 'openai/model-1/check',
    input: 9,
    output: 5
  });
  expect(sent).toHaveBeenCalledOnce();
});

test('511.4 · 没成功时给出状态和代号，不给对方的原话', async () => {
  const sent = answer(401, { error: { code: 'invalid_api_key', message: 'the key not-a-real-key is wrong' } });
  vi.stubGlobal('fetch', sent);
  const found = await tryOut(reply, 'not-a-real-key');
  expect(found).toMatchObject({ ok: false, status: 401, code: 'invalid_api_key' });
  expect(JSON.stringify(found)).not.toContain('not-a-real-key');
  expect(sent).toHaveBeenCalledOnce();
  vi.stubGlobal('fetch', answer(200, { unexpected: true }));
  expect(await tryOut(reply, 'not-a-real-key')).toMatchObject({ ok: false, code: 'answer' });
  vi.stubGlobal('fetch', answer(200, { base_resp: { status_code: 1004 } }));
  expect(await tryOut(speech, 'not-a-real-key')).toMatchObject({ ok: false, status: 200 });
});
