import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { captureLog } from '@meetmomo/momo-probe/log';
import { billedCharacters, minimaxSpeech } from '../dist/index.js';

// MOMO-US-406: one request to MiniMax, what it says and how every answer is counted.
const step = {
  baseUrl: 'https://api.minimax.cn/v1/',
  apiKey: 'speech-key-406',
  model: 'speech-test-turbo',
  voices: ['voice-one', 'voice-two'],
  dailyCharacters: 1000
} as const;
const wav = Buffer.concat([Buffer.from('RIFF\x64\0\0\0WAVEfmt '), Buffer.alloc(100, 7)]);
const made = (extra: object = {}) => ({
  data: { audio: wav.toString('hex'), status: 2 },
  extra_info: { usage_characters: 11 },
  base_resp: { status_code: 0, status_msg: 'success' },
  ...extra
});
const words = '回复原文-今天辛苦了';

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
function serve(answer: () => Response | Promise<Response>) {
  const sent: { url: string; options: RequestInit; body: any }[] = [];
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    sent.push({ url, options, body: JSON.parse(String(options.body)) });
    return answer();
  });
  return sent;
}
const speak = (tone = 'warm', voice = 'Serena', signal = new AbortController().signal) =>
  minimaxSpeech(step).synthesize(words, tone, voice, signal);

test('406.3 · 只发模型名、回复文字、音色、语速、情绪和音频格式，不跟随跳转', async () => {
  const sent = serve(() => Response.json(made()));
  const spoken = await speak();
  expect(spoken).toEqual({ outcome: 'success', characters: 11, audio: new Uint8Array(wav) });
  expect(sent).toHaveLength(1);
  const [{ url, options, body }] = sent;
  expect(url).toBe('https://api.minimax.cn/v1/t2a_v2');
  expect(options.redirect).toBe('error');
  expect(options.headers).toEqual({ Authorization: 'Bearer speech-key-406', 'Content-Type': 'application/json' });
  expect(body).toEqual({
    model: 'speech-test-turbo',
    text: words,
    stream: false,
    output_format: 'hex',
    voice_setting: { voice_id: 'voice-one', emotion: 'calm', speed: 1 },
    audio_setting: { format: 'wav', sample_rate: 24000, channel: 1 }
  });
  expect(lines).toEqual([]);
});

test('406.4 · 三种语气各有固定的情绪和语速，两个音色位置对应两个音色', async () => {
  const sent = serve(() => Response.json(made()));
  for (const tone of ['warm', 'bright', 'gentle']) await speak(tone);
  await speak('warm', 'Vivian');
  await speak('unheard-of', 'nobody');
  expect(sent.map(({ body }) => body.voice_setting)).toEqual([
    { voice_id: 'voice-one', emotion: 'calm', speed: 1 },
    { voice_id: 'voice-one', emotion: 'happy', speed: 1.05 },
    { voice_id: 'voice-one', emotion: 'calm', speed: 0.9 },
    { voice_id: 'voice-two', emotion: 'calm', speed: 1 },
    { voice_id: 'voice-one', emotion: 'calm', speed: 1 }
  ]);
});

const refused = (status_code: number) => () =>
  Response.json({ base_resp: { status_code, status_msg: `对方的说明 ${words}` } });
test.each([
  ['限流', refused(1002), { outcome: 'failed', characters: 0 }],
  ['余额不足', refused(1008), { outcome: 'failed', characters: 0 }],
  ['套餐用完', refused(2056), { outcome: 'failed', characters: 0 }],
  ['密钥不对', refused(1004), { outcome: 'failed', characters: 0 }],
  ['内容敏感', refused(1026), { outcome: 'blocked', characters: 0 }],
  ['对方内部错误', refused(1000), { outcome: 'unknown' }],
  ['网关错误', () => new Response(words, { status: 502 }), { outcome: 'unknown' }],
  ['请求被拒', () => new Response(words, { status: 401 }), { outcome: 'failed', characters: 0 }],
  ['不是 JSON', () => new Response(words), { outcome: 'unknown' }],
  ['没有状态码', () => Response.json({ data: made().data }), { outcome: 'unknown' }],
  [
    '打不开的音频',
    () => Response.json(made({ data: { audio: 'ff'.repeat(200) } })),
    { outcome: 'failed', characters: 11 }
  ],
  ['没有音频', () => Response.json(made({ data: null })), { outcome: 'failed', characters: 11 }]
])('406.5 · %s：只请求一次，日志只有代码', async (_, answer, expected) => {
  const sent = serve(answer);
  expect(await speak()).toEqual(expected);
  expect(sent).toHaveLength(1);
  expect(lines).toHaveLength(1);
  expect(lines[0]).toContain('speech_request_failed');
  for (const secret of [words, '对方的说明', step.apiKey, 'api.minimax.cn']) expect(lines[0]).not.toContain(secret);
});

test('406.5 · 没连上不算花费，中途断开算结果不明', async () => {
  serve(() => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } })));
  expect(await speak()).toEqual({ outcome: 'cancelled', characters: 0 });
  serve(() => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } })));
  expect(await speak()).toEqual({ outcome: 'unknown' });
  const stopped = new AbortController();
  serve(() => {
    stopped.abort();
    return Promise.reject(stopped.signal.reason);
  });
  expect(await speak('warm', 'Serena', stopped.signal)).toEqual({ outcome: 'unknown' });
});

test('406.6 · 一个汉字按 2 个字符算，字母、数字、空格和标点按 1 个', () => {
  // A real reply and what MiniMax billed for it.
  expect(billedCharacters('晚霞确实很美，能治愈一天的疲惫呢。那片晚霞是什么颜色的呀？')).toBe(55);
  expect(billedCharacters('你好')).toBe(4);
  expect(billedCharacters('Hi 7')).toBe(4);
  expect(billedCharacters('你好 Momo')).toBe(9);
});

test('对方没有给出计费字数时不猜', async () => {
  serve(() => Response.json(made({ extra_info: {} })));
  expect(await speak()).toEqual({ outcome: 'success', audio: new Uint8Array(wav) });
});
