import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { captureLog } from '@meetmomo/momo-probe/log';
import { outsideVoice } from '@meetmomo/momo-contract';
import { languageName } from '../../wording/src/languages.ts';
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

test('每个音色用自己的模型，CosyVoice 只有语速，千问 TTS 没有语气和语速', async () => {
  const sent = serve(() => Response.json(made()));
  await speak('Cherry', 'gentle');
  await speak('longze_v3.1', 'gentle');
  const base = 'qwen-audio-3.0-tts-flash-longlanghongmo';
  const japanese = 'qwen-audio-3.1-tts-flash-nagi_ja';
  for (const voice of [base, japanese, 'longanlufeng', 'longjiaxin_v3', 'longgaoseng']) await speak(voice, 'gentle');
  const [qwen, , audio, , ...others] = sent;
  const gentle = { rate: 0.9, instruction: '用轻柔安慰的语气，慢慢地说。' };
  expect(others.filter(({ body }) => body).map(({ body }) => body)).toEqual(
    [
      ['qwen-audio-3.0-tts-flash', base, gentle],
      ['qwen-audio-3.1-tts-flash', japanese, gentle],
      ['qwen-audio-3.0-tts-plus', 'longanlufeng', gentle],
      ['cosyvoice-v3-flash', 'longjiaxin_v3', { rate: 0.9 }],
      ['cosyvoice-v2', 'longgaoseng', { rate: 0.9 }]
    ].map(([model, voice, tone]) => ({
      model,
      input: { text: words, voice, format: 'wav', sample_rate: 24000, ...(tone as object) }
    }))
  );
  expect([qwen!.url, qwen!.body]).toEqual([
    'https://space.cn-beijing.maas.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation',
    { model: 'qwen3-tts-flash', input: { text: words, voice: 'Cherry' } }
  ]);
  expect(audio!.body.input).toMatchObject(gentle);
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

test('411.2 · 编号不重复、都能保存，同名的靠型号分得开', async () => {
  const { defaults, voices: list } = bailianSpeech(step);
  const voices = await list();
  const ids = voices.map(({ id }) => id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids).toEqual(expect.arrayContaining([...defaults]));
  for (const id of ids) expect(outsideVoice.safeParse(`aliyun/${id}`).success, id).toBe(true);
  const told = voices.map(({ name, description }) => `${name} ${description}`);
  const twice = told.filter((line, index) => told.indexOf(line) < index);
  expect(twice).toEqual([]);
  expect(voices.filter(({ name }) => name === '龙安洋')).toEqual([
    {
      id: 'longanyang_v3.1',
      name: '龙安洋',
      description: '男 · 阳光大男孩 · 千问 3.1',
      language: 'zh',
      speaker: 'man'
    },
    { id: 'longanyang', name: '龙安洋', description: '男 · 阳光大男孩 · CosyVoice 3', language: 'zh', speaker: 'man' }
  ]);
  expect(voices.find(({ name }) => name === '顽屁小孩')?.speaker).toBe('child');
  // The page writes out each language, and so does the phone, which has a list of its own.
  for (const page of ['zh-CN', 'en'] as const) {
    const names = new Intl.DisplayNames([page], { type: 'language' });
    for (const { language } of voices) {
      expect(names.of(language)).not.toBe(language);
      expect(languageName(page, language)).not.toBe(language.toUpperCase());
    }
  }
  // Only the robot sounds like nobody.
  expect(new Set(voices.filter(({ speaker }) => !speaker).map(({ name }) => name))).toEqual(new Set(['龙机器']));
});
