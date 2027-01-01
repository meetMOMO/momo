import dns from 'node:dns/promises';
import { connect } from 'node:net';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { captureLog } from '@meetmomo/momo-probe/log';
import {
  adapters,
  chatCompletionsProvider,
  knownHost,
  managedProblem,
  mount,
  readHosts,
  serviceOf,
  tryOut,
  Unsent,
  type Adapter,
  type Managed,
  type ManagedStep
} from '../dist/index.js';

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
let lines: string[];
let restore: () => void;
// Where the names lead. No test asks a real name server.
let lookup: ReturnType<typeof leadsTo>;
const leadsTo = (...addresses: string[]) =>
  vi
    .spyOn(dns, 'lookup')
    .mockImplementation((async () =>
      addresses.map(address => ({ address, family: address.includes(':') ? 6 : 4 }))) as any);
beforeEach(() => {
  lines = [];
  restore = captureLog((_, line) => lines.push(line));
  lookup = leadsTo('203.0.113.7');
});
afterEach(() => {
  restore();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test('412.4 · 用不了的那家和真的调用时用同一个名字，地址坏了也有名字', () => {
  const at = (baseUrl: string): Managed => ({ ...reply, baseUrl });
  const hearing: Managed = { ...reply, step: 'hearing' };
  const reader: Managed = {
    ...speech,
    adapter: 'bailian',
    baseUrl: 'https://dashscope.aliyuncs.com',
    model: 'qwen3-tts-flash'
  };
  for (const found of [
    at('https://dashscope.aliyuncs.com/compatible-mode/v1'),
    reply,
    at('https://service.example/v1')
  ])
    expect(serviceOf(found)).toBe(mount(found, 'key-1').reply!.external!.service);
  for (const found of [speech, reader]) expect(serviceOf(found)).toBe(mount(found, 'key-1').speech!.service);
  expect(serviceOf(hearing)).toBe(mount(hearing, 'key-1').hearing!.service);
  expect(serviceOf(at('not an address'))).toBe('external');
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

// MOMO-US-414: a name that is allowed can still lead to a machine inside. One request of every kind that a service from
// the console can get, for every adapter there is.
const signal = new AbortController().signal;
const wav = Buffer.concat([Buffer.from('RIFF\x64\0\0\0WAVEfmt '), Buffer.alloc(100, 7)]);
const examples: Record<Adapter, Omit<Managed, 'step'>> = {
  chat: { ...reply, baseUrl: 'https://chat.example/v1' },
  minimax: { ...speech, baseUrl: 'https://minimax.example/v1' },
  bailian: { adapter: 'bailian', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', daily: 1000 }
};
const setUp = Object.entries(adapters).flatMap(([adapter, steps]) =>
  steps.map((step): Managed => ({ ...examples[adapter as Adapter], step }))
);
const use: Record<ManagedStep, (service: ReturnType<typeof mount>) => Promise<unknown>> = {
  reply: ({ reply }) =>
    reply!.review('草稿', 'id', signal).catch(error => ({ outcome: error instanceof Unsent ? 'cancelled' : 'other' })),
  speech: ({ speech }) => speech!.synthesize('回复', 'warm', speech!.defaults[0], signal),
  hearing: ({ hearing }) => hearing!.transcribe(new Uint8Array(400), signal)
};

describe.each(setUp)('414.5 · $adapter 的 $step', settings => {
  test.each([
    ['本机', '127.0.0.1'],
    ['本机的另一种写法', '0.0.0.0'],
    ['本机 IPv6', '::1'],
    ['私有网段 10', '10.1.2.3'],
    ['私有网段 172', '172.16.0.9'],
    ['私有网段 192', '192.168.1.1'],
    ['组网用的共享网段', '100.64.0.1'],
    ['云主机的凭证地址', '169.254.169.254'],
    ['IPv6 私有网段', 'fd00::1'],
    ['IPv6 链路本地', 'fe80::1'],
    ['写成 IPv6 的内网地址', '::ffff:10.0.0.1'],
    ['一个外网一个内网', '203.0.113.7', '10.0.0.1']
  ])('域名解析到%s：什么都不发，记为没发出，日志只写代号', async (_, ...addresses) => {
    leadsTo(...addresses);
    const sent = answer(200, {});
    vi.stubGlobal('fetch', sent);
    expect(await use[settings.step](mount(settings, 'not-a-real-key'))).toMatchObject({ outcome: 'cancelled' });
    expect(await tryOut(settings, 'not-a-real-key')).toMatchObject({ ok: false, code: 'INSIDE_ADDRESS' });
    expect(sent).not.toHaveBeenCalled();
    expect(lines.join('\n')).toContain('INSIDE_ADDRESS');
    for (const secret of [...addresses, new URL(settings.baseUrl).host]) expect(lines.join('\n')).not.toContain(secret);
  });

  test('每次请求都重新查，刚发过一次以后域名改指内网也拦得住', async () => {
    const sent = answer(200, {});
    vi.stubGlobal('fetch', sent);
    const service = mount(settings, 'not-a-real-key');
    await use[settings.step](service);
    expect(sent).toHaveBeenCalledOnce();
    expect(lookup).toHaveBeenCalledExactlyOnceWith(new URL(settings.baseUrl).hostname, expect.anything());
    leadsTo('10.0.0.1');
    expect(await use[settings.step](service)).toMatchObject({ outcome: 'cancelled' });
    expect(sent).toHaveBeenCalledOnce();
  });

  test('查不到域名也不发，记为没发出', async () => {
    lookup.mockRejectedValue(Object.assign(new Error('getaddrinfo chat.example'), { code: 'EAI_FAIL' }));
    const sent = answer(200, {});
    vi.stubGlobal('fetch', sent);
    expect(await use[settings.step](mount(settings, 'not-a-real-key'))).toMatchObject({ outcome: 'cancelled' });
    expect(sent).not.toHaveBeenCalled();
    expect(lines.join('\n')).not.toContain('chat.example');
  });
});

test('414.5 · 查域名的问法和真正连接时一样，服务器没有 IPv6 就不问 IPv6', async () => {
  const asked = await new Promise(resolve =>
    connect({
      host: 'chat.example',
      port: 443,
      lookup(_, options, done) {
        resolve(options);
        done(new Error('stopped'), []);
      }
    }).on('error', () => {})
  );
  vi.stubGlobal('fetch', answer(200, {}));
  await tryOut(reply, 'not-a-real-key');
  expect(lookup).toHaveBeenCalledExactlyOnceWith('api.openai.com', asked);
});

test('414.5 · 查域名一直没有结果时，到时间就停', async () => {
  lookup.mockReturnValue(new Promise(() => {}) as any);
  const sent = answer(200, {});
  vi.stubGlobal('fetch', sent);
  expect(await tryOut(speech, 'not-a-real-key', 20)).toMatchObject({ ok: false, code: 'aborted' });
  expect(sent).not.toHaveBeenCalled();
});

test('414.5 · 音色清单也一样，百炼存录音的域名指向内网时不去取', async () => {
  leadsTo('10.0.0.1');
  const listed = answer(200, {});
  vi.stubGlobal('fetch', listed);
  await expect(mount(speech, 'not-a-real-key').speech!.voices()).rejects.toThrow();
  expect(listed).not.toHaveBeenCalled();

  const store = 'result.oss-cn-beijing.aliyuncs.com';
  const made = { output: { audio: { url: `http://${store}/a.wav` } }, usage: { characters: 4 } };
  let inside = false;
  lookup.mockImplementation((async (name: string) => [
    { address: inside && name === store ? '10.0.0.1' : '203.0.113.7', family: 4 }
  ]) as any);
  const sent = vi.fn(async (address: string | URL) =>
    new URL(address).hostname === store ? new Response(wav) : Response.json(made)
  );
  vi.stubGlobal('fetch', sent);
  const { speech: bailian } = mount({ ...examples.bailian, step: 'speech' }, 'not-a-real-key');
  const read = () => bailian!.synthesize('回复', 'warm', bailian!.defaults[0], signal);
  expect(await read()).toMatchObject({ outcome: 'success' });
  expect(sent).toHaveBeenCalledTimes(2);
  inside = true;
  // It was made and charged. Only fetching it is refused.
  expect(await read()).toMatchObject({ outcome: 'failed', characters: 4 });
  expect(sent).toHaveBeenCalledTimes(3);
});

test('414.5 · 明确允许的本机代理照常能用，`.env` 里填的内网模型不受影响', async () => {
  const body = { choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: '天高云淡。' } }] };
  const sent = answer(200, body);
  vi.stubGlobal('fetch', sent);
  leadsTo('10.0.0.1');
  for (const baseUrl of ['http://127.0.0.1:9000/v1', 'http://localhost:9000/v1', 'http://[::1]:9000/v1'])
    expect(await tryOut({ ...reply, baseUrl }, 'not-a-real-key'), baseUrl).toMatchObject({ ok: true });
  const own = chatCompletionsProvider({ baseUrl: 'https://model.internal/v1', apiKey: 'not-a-real-key', model: 'own' });
  expect(await own.sample!(signal)).toBe('天高云淡。');
  expect(sent).toHaveBeenCalledTimes(4);
  expect(lookup).not.toHaveBeenCalled();
});

test('414.5 · 代理软件给每个域名都答 198.18 开头的地址，不当成内网', async () => {
  leadsTo('198.18.0.12');
  const sent = answer(200, {});
  vi.stubGlobal('fetch', sent);
  await tryOut(reply, 'not-a-real-key');
  expect(sent).toHaveBeenCalledOnce();
});
