import { bailianFamilies } from './bailian-voices.js';
import { direct, networkCode, neverSent, serviceAt, type Send } from './endpoint.js';
import type { Failure } from './provider.js';
import {
  billed,
  billedCharacters,
  isObject,
  limited,
  playable,
  speechFailure,
  type ExternalSpeech,
  type ServiceVoice
} from './speech.js';

// Alibaba Cloud's Bailian reads replies aloud (MOMO-US-411).
export type BailianStep = {
  baseUrl: string;
  apiKey: string;
  dailyCharacters: number;
  send?: Send;
  failed?: (failure: Failure) => void;
};

// Each tone of a reply keeps one instruction and one pace. Some models take only the pace, Qwen3-TTS takes neither.
const expressions: Record<string, { instruction: string; rate: number }> = {
  warm: { instruction: '用亲切自然的语气，像朋友聊天一样说。', rate: 1 },
  bright: { instruction: '用轻快开心的语气说。', rate: 1.05 },
  gentle: { instruction: '用轻柔安慰的语气，慢慢地说。', rate: 0.9 }
};

const speakers: Record<string, ServiceVoice['speaker']> = { 女: 'woman', 男: 'man', 童声: 'child' };
const voices: readonly ServiceVoice[] = bailianFamilies.flatMap(({ family, prefix = '', voices }) =>
  voices.map(([id, name, description, language = 'zh']) => {
    const speaker = speakers[description.split(' · ')[0]!];
    return {
      id: prefix + id,
      name,
      description: `${description} · ${family}`,
      language,
      ...(speaker ? { speaker } : {})
    };
  })
);
const families = new Map(
  bailianFamilies.flatMap(family => family.voices.map(([id]) => [(family.prefix ?? '') + id, family] as const))
);
const familyOf = (voice: string) => families.get(voice) ?? bailianFamilies[0]!;
function request(text: string, tone: string, voice: string) {
  const { model, takes } = familyOf(voice);
  if (takes === 'nothing')
    return { path: '/services/aigc/multimodal-generation/generation', body: { model, input: { text, voice } } };
  const { instruction, rate } = expressions[tone] ?? expressions.warm!;
  return {
    path: '/services/audio/tts/SpeechSynthesizer',
    body: {
      model,
      input: { text, voice, format: 'wav', sample_rate: 24000, rate, ...(takes === 'pace' ? {} : { instruction }) }
    }
  };
}

// The answer names a signed address in Aliyun's storage, written as plain http. Nothing is fetched from anywhere else.
function recordingAt(value: unknown, target: string) {
  const url = typeof value === 'string' ? URL.parse(value) : null;
  if (!url || url.origin === new URL(target).origin) return url;
  if (serviceAt(url.href) !== 'aliyun') return null;
  url.protocol = 'https:';
  return url;
}

export function bailianSpeech({
  baseUrl,
  apiKey,
  dailyCharacters,
  send = direct,
  failed: told
}: BailianStep): ExternalSpeech {
  // The same address as for replies will do. Speech is under another path of that host.
  const target = `${new URL(baseUrl).origin}/api/v1`;
  const failed = speechFailure('aliyun', told);
  return {
    service: 'aliyun',
    target,
    config: voice => `aliyun/${familyOf(voice).model}/wav-24k-v1`,
    dailyCharacters,
    estimate: billedCharacters,
    defaults: ['longanlingxin_v3.1', 'longze_v3.1'],
    voices: async () => voices,
    async synthesize(text, tone, voice, signal) {
      const { path, body: sent } = request(text, tone, voice);
      let response: Response;
      try {
        response = await send(target + path, {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          redirect: 'error',
          signal,
          body: JSON.stringify(sent)
        });
      } catch (error) {
        const code = signal.aborted ? 'aborted' : networkCode(error);
        return neverSent(code) ? failed('cancelled', { code }, 0) : failed('unknown', { code });
      }
      const { status } = response;
      let body: unknown;
      try {
        body = JSON.parse((await limited(response)).toString('utf8'));
      } catch {
        if (response.ok) return failed('unknown', { status, code: signal.aborted ? 'aborted' : 'unreadable' });
      }
      const result = isObject(body) ? body : {};
      if (!response.ok) {
        const code = typeof result.code === 'string' && /^[\w.-]{1,64}$/.test(result.code) ? result.code : undefined;
        if (code && /^data_?inspection_?failed$/i.test(code)) return failed('blocked', { status, code }, 0);
        return status >= 500 || status === 408
          ? failed('unknown', { status, code })
          : failed('failed', { status, code }, 0);
      }
      const characters = billed(isObject(result.usage) ? result.usage.characters : undefined);
      const output = isObject(result.output) ? result.output : {};
      const url = recordingAt(isObject(output.audio) ? output.audio.url : undefined, target);
      if (!url) return failed(characters === undefined ? 'unknown' : 'failed', { status, code: 'audio' }, characters);
      // From here on it was made and charged, whether or not anyone gets to play it. The key does not go along.
      let audio: Uint8Array<ArrayBuffer> | undefined;
      try {
        const recording = await send(url, { redirect: 'error', signal });
        if (recording.ok) audio = playable(await limited(recording));
        else void recording.body?.cancel().catch(() => {});
      } catch {
        // Reported below, without the address: whoever has it can listen.
      }
      if (!audio) return failed('failed', { status, code: signal.aborted ? 'aborted' : 'audio' }, characters);
      return { outcome: 'success', ...(characters === undefined ? {} : { characters }), audio };
    }
  };
}
