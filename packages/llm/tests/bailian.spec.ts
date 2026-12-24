import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { captureLog } from '@meetmomo/momo-probe/log';
import { bailianSpeech } from '../dist/index.js';

// MOMO-US-411: Bailian reads one reply. One request makes it, a second one fetches the recording.
const step = {
  // As filled in for the replies.
  baseUrl: 'https://space.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',
  apiKey: 'speech-key-411',
  dailyCharacters: 1000
};
const words = '回复原文-今天辛苦了';
const stored = 'http://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/1/a.wav?Signature=signed-411';
// As the service writes it: made while speaking, so the header does not know how long it gets.
const wav = Buffer.alloc(144, 7);
wav.write('RIFF', 0, 'latin1');
wav.writeUInt32LE(0x7fffffbf, 4);
wav.write('WAVEfmt ', 8, 'latin1');
wav.write('data', 36, 'latin1');
wav.writeUInt32LE(0x7fffff9b, 40);
const made = (extra: object = {}) => ({
  output: { audio: { data: '', id: 'audio_1', url: stored }, finish_reason: 'stop' },
  usage: { characters: 19 },
  request_id: 'r1',
  ...extra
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
type Answer = () => Response | Promise<Response>;
function serve(answer: Answer, recording: Answer = () => new Response(wav)) {
  const sent: { url: string; options: RequestInit; body?: any }[] = [];
  vi.stubGlobal('fetch', async (address: string | URL, options: RequestInit) => {
    const url = String(address);
    sent.push({ url, options, ...(options.body ? { body: JSON.parse(String(options.body)) } : {}) });
    return options.method === 'POST' ? answer() : recording();
  });
  return sent;
}
const speak = (voice = 'longanlingxin_v3.1', tone = 'warm', signal = new AbortController().signal) =>
  bailianSpeech(step).synthesize(words, tone, voice, signal);

test('411.3 · 只发模型名、回复文字、音色、语气、语速和格式；取录音时不带密钥，改走 https', async () => {
  const sent = serve(() => Response.json(made()));
  const spoken = await speak();
  expect([spoken.outcome, spoken.characters]).toEqual(['success', 19]);
  expect(sent).toHaveLength(2);
  const [asked, fetched] = sent;
  expect(asked!.url).toBe('https://space.cn-beijing.maas.aliyuncs.com/api/v1/services/audio/tts/SpeechSynthesizer');
  expect(asked!.options.redirect).toBe('error');
  expect(asked!.options.headers).toEqual({
    Authorization: 'Bearer speech-key-411',
    'Content-Type': 'application/json'
  });
  expect(asked!.body).toEqual({
    model: 'qwen-audio-3.1-tts-flash',
    input: {
      text: words,
      voice: 'longanlingxin_v3.1',
      format: 'wav',
      sample_rate: 24000,
      instruction: '用亲切自然的语气，像朋友聊天一样说。',
      rate: 1
    }
  });
  expect(fetched!.url).toBe(stored.replace('http:', 'https:'));
  expect([fetched!.options.headers, fetched!.options.redirect]).toEqual([undefined, 'error']);
  expect(lines).toEqual([]);
});

test('文件头写成真实的长度，播放器不会显示几个小时', async () => {
  serve(() => Response.json(made()));
  const { audio } = await speak();
  const header = new DataView(audio!.buffer);
  expect([audio!.length, header.getUint32(4, true), header.getUint32(40, true)]).toEqual([144, 136, 100]);
  expect(audio!.subarray(44)).toEqual(new Uint8Array(wav.subarray(44)));
});

test('每个音色用自己的模型，千问 TTS 没有语气和语速', async () => {
  const sent = serve(() => Response.json(made()));
  await speak('Cherry', 'gentle');
  await speak('longze_v3.1', 'gentle');
  const [qwen, , audio] = sent;
  expect([qwen!.url, qwen!.body]).toEqual([
    'https://space.cn-beijing.maas.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation',
    { model: 'qwen3-tts-flash', input: { text: words, voice: 'Cherry' } }
  ]);
  expect(audio!.body.input).toMatchObject({ rate: 0.9, instruction: '用轻柔安慰的语气，慢慢地说。' });
  const { config } = bailianSpeech(step);
  expect([config('Cherry'), config('longze_v3.1')]).toEqual([
    'aliyun/qwen3-tts-flash/wav-24k-v1',
    'aliyun/qwen-audio-3.1-tts-flash/wav-24k-v1'
  ]);
});

const refused = (status: number, code?: string) => () =>
  Response.json({ code, message: `对方的说明 ${words}`, request_id: 'r1' }, { status });
const elsewhere = (url: unknown) => () => Response.json(made({ output: { audio: { url } } }));
test.each<[string, Answer, object, number, Answer?]>([
  ['限流', refused(429, 'Throttling.RateQuota'), { outcome: 'failed', characters: 0 }, 1],
  ['密钥不对', refused(401, 'InvalidApiKey'), { outcome: 'failed', characters: 0 }, 1],
  ['没有这个音色', refused(400, 'InvalidParameter'), { outcome: 'failed', characters: 0 }, 1],
  ['内容敏感', refused(400, 'DataInspectionFailed'), { outcome: 'blocked', characters: 0 }, 1],
  ['对方内部错误', refused(500, 'InternalError'), { outcome: 'unknown' }, 1],
  ['不是 JSON', () => new Response(words), { outcome: 'unknown' }, 1],
  ['没有录音地址', elsewhere(undefined), { outcome: 'failed', characters: 19 }, 1],
  ['录音放在别处', elsewhere('https://example.com/a.wav'), { outcome: 'failed', characters: 19 }, 1],
  ['像阿里云的地址', elsewhere('https://aliyuncs.com.example/a.wav'), { outcome: 'failed', characters: 19 }, 1],
  [
    '取不到录音',
    () => Response.json(made()),
    { outcome: 'failed', characters: 19 },
    2,
    () => new Response(words, { status: 403 })
  ],
  [
    '录音打不开',
    () => Response.json(made()),
    { outcome: 'failed', characters: 19 },
    2,
    () => new Response(words.repeat(20))
  ]
])('411.3 · %s：不重试，日志只有代码', async (_, answer, expected, requests, recording) => {
  const sent = serve(answer, recording);
  expect(await speak()).toEqual(expected);
  expect(sent).toHaveLength(requests);
  expect(lines).toHaveLength(1);
  expect(lines[0]).toContain('speech_request_failed');
  for (const secret of [words, '对方的说明', step.apiKey, 'aliyuncs.com', 'signed-411'])
    expect(lines[0]).not.toContain(secret);
});

test('没连上不算花费，中途断开算结果不明', async () => {
  serve(() => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } })));
  expect(await speak()).toEqual({ outcome: 'cancelled', characters: 0 });
  const stopped = new AbortController();
  serve(() => {
    stopped.abort();
    return Promise.reject(stopped.signal.reason);
  });
  expect(await speak('Cherry', 'warm', stopped.signal)).toEqual({ outcome: 'unknown' });
});

test('411.2 · 音色编号不重复，默认的两个都在列表里', async () => {
  const { voices, defaults } = bailianSpeech(step);
  const list = await voices();
  const ids = list.map(({ id }) => id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids).toEqual(expect.arrayContaining([...defaults, 'Cherry', 'Kiki']));
  for (const voice of list) expect(voice.name && voice.description, voice.id).toBeTruthy();
  expect(new Set(list.map(({ language }) => language))).toEqual(new Set(['zh', 'yue', 'en']));
});
