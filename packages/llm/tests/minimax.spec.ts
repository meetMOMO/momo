import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { captureLog } from '@meetmomo/momo-probe/log';
import { languageName } from '../../wording/src/languages.ts';
import { billedCharacters, minimaxSpeech } from '../dist/index.js';
import { languages } from '../dist/minimax.js';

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
const speak = (tone = 'warm', voice = 'voice-one', signal = new AbortController().signal) =>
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

test('406.4 · 三种语气各有固定的情绪和语速，音色按给的编号', async () => {
  const sent = serve(() => Response.json(made()));
  for (const tone of ['warm', 'bright', 'gentle']) await speak(tone);
  await speak('warm', 'Chinese (Mandarin)_Warm_Bestie');
  await speak('unheard-of');
  expect(sent.map(({ body }) => body.voice_setting)).toEqual([
    { voice_id: 'voice-one', emotion: 'calm', speed: 1 },
    { voice_id: 'voice-one', emotion: 'happy', speed: 1.05 },
    { voice_id: 'voice-one', emotion: 'calm', speed: 0.9 },
    { voice_id: 'Chinese (Mandarin)_Warm_Bestie', emotion: 'calm', speed: 1 },
    { voice_id: 'voice-one', emotion: 'calm', speed: 1 }
  ]);
});

const refused = (status_code: number) => () =>
  Response.json({ base_resp: { status_code, status_msg: `对方的说明 ${words}` } });
test.each([
  ['限流', refused(1002), { outcome: 'failed', characters: 0 }],
  ['没有这个音色', refused(2054), { outcome: 'failed', characters: 0 }],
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
  expect(await speak('warm', 'voice-one', stopped.signal)).toEqual({ outcome: 'unknown' });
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

test('411.2 · 音色向 MiniMax 要，只要系统音色，有说明的在前，认出语言，只问一次', async () => {
  const sent = serve(() =>
    Response.json({
      system_voice: [
        { voice_id: 'male-qn-qingse', voice_name: '青涩青年音色', description: [] },
        {
          voice_id: 'Chinese (Mandarin)_Warm_Bestie',
          voice_name: '温暖闺蜜',
          description: ['一位温暖清脆的青年女性闺蜜声音。'],
          created_time: '1970-01-01'
        },
        { voice_id: 'Cantonese_GentleLady', voice_name: '温柔女声', description: null },
        { voice_id: 'Arrogant_Miss', voice_name: '嚣张小姐' },
        { voice_id: 'Sweet_Girl', voice_name: 'Sweet Girl' },
        { voice_id: 'hindi_female_1_v2', voice_name: 'News Anchor' },
        { voice_id: 'cute_boy', voice_name: '可爱男童' },
        { voice_id: 'unnamed', voice_name: '' },
        { voice_id: 'presenter_male', voice_name: '新名字' }
      ],
      base_resp: { status_code: 0 }
    })
  );
  const speech = minimaxSpeech(step);
  const voices = await speech.voices();
  expect(voices.slice(0, 9)).toEqual([
    {
      id: 'Chinese (Mandarin)_Warm_Bestie',
      name: '温暖闺蜜',
      description: '一位温暖清脆的青年女性闺蜜声音。',
      language: 'zh',
      speaker: 'woman'
    },
    { id: 'male-qn-qingse', name: '青涩青年', language: 'zh', speaker: 'man' },
    { id: 'Cantonese_GentleLady', name: '温柔女声', language: 'yue', speaker: 'woman' },
    { id: 'Arrogant_Miss', name: '嚣张小姐', language: 'zh', speaker: 'woman' },
    { id: 'Sweet_Girl', name: 'Sweet Girl', language: 'en', speaker: 'woman' },
    { id: 'hindi_female_1_v2', name: 'News Anchor', language: 'hi', speaker: 'woman' },
    { id: 'cute_boy', name: '可爱男童', language: 'zh', speaker: 'child' },
    { id: 'unnamed', name: 'unnamed', language: 'en' },
    { id: 'presenter_male', name: '新名字', language: 'zh', speaker: 'man' }
  ]);
  // Voices that work but are not in the list come last, and never twice.
  const ids = voices.map(({ id }) => id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(voices.slice(9)).toContainEqual({
    id: 'Chinese (Mandarin)_BashfulGirl',
    name: '害羞女孩',
    language: 'zh',
    speaker: 'woman'
  });
  expect(voices.find(({ name }) => name === 'Trustworthy Man')?.speaker).toBe('man');
  expect(await speech.voices()).toBe(voices);
  // Cloned voices may be a real person's.
  expect(sent.map(({ url, body }) => [url, body])).toEqual([
    ['https://api.minimax.cn/v1/get_voice', { voice_type: 'system' }]
  ]);
});

test('411.2 · 认得出的每种语言，手机上都有中文和英文的名字，不写成代号', () => {
  for (const code of Object.values(languages))
    for (const page of ['zh-CN', 'en'] as const) expect(languageName(page, code)).not.toBe(code.toUpperCase());
  expect([languageName('zh-CN', 'uk'), languageName('en', 'uk')]).toEqual(['乌克兰语', 'Ukrainian']);
});

test('411.6 · 读不到音色时报错，下次再问，不留着失败的结果', async () => {
  const speech = minimaxSpeech(step);
  for (const answer of [
    refused(1004),
    () => new Response(words, { status: 502 }),
    () => Response.json({ system_voice: [], base_resp: { status_code: 0 } }),
    () => Promise.reject(new TypeError('fetch failed'))
  ]) {
    serve(answer);
    await expect(speech.voices()).rejects.toThrow();
  }
  expect(lines).toHaveLength(4);
  for (const line of lines) for (const secret of [words, step.apiKey]) expect(line).not.toContain(secret);
  serve(() => Response.json({ system_voice: [{ voice_id: 'a', voice_name: 'A' }], base_resp: { status_code: 0 } }));
  expect((await speech.voices())[0]).toEqual({ id: 'a', name: 'A', language: 'en' });
});
