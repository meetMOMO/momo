import { z } from 'zod';
import { minimaxUnlisted } from './minimax-voices.js';
import { direct, networkCode, neverSent, type Send } from './endpoint.js';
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

// MiniMax reads replies aloud (MOMO-US-406).
export type SpeechStep = {
  baseUrl: string;
  apiKey: string;
  model: string;
  // Read with these until the account picks a voice.
  voices: readonly [string, string];
  dailyCharacters: number;
  send?: Send;
  failed?: (failure: Failure) => void;
};

// Each tone of a reply keeps one emotion and one pace.
const expressions: Record<string, { emotion: string; speed: number }> = {
  warm: { emotion: 'calm', speed: 1 },
  bright: { emotion: 'happy', speed: 1.05 },
  gentle: { emotion: 'calm', speed: 0.9 }
};
// The service answers its own errors with HTTP 200 and a code in the body. Refusals are not charged.
// 2054 is a voice that does not exist, 2056 a used-up plan.
const refusals = new Set([1002, 1004, 1008, 1039, 1042, 2013, 2049, 2054, 2056]);
const sensitive = new Set([1026, 1027]);

function decode(value: unknown) {
  if (typeof value !== 'string' || value.length % 2 || /[^0-9a-f]/i.test(value)) return;
  return playable(Buffer.from(value, 'hex'));
}

// The list says nothing about languages, but most ids start with one.
export const minimaxLanguages: Record<string, string> = {
  arabic: 'ar',
  cantonese: 'yue',
  czech: 'cs',
  dutch: 'nl',
  english: 'en',
  finnish: 'fi',
  french: 'fr',
  german: 'de',
  greek: 'el',
  hindi: 'hi',
  indonesian: 'id',
  italian: 'it',
  japanese: 'ja',
  korean: 'ko',
  polish: 'pl',
  portuguese: 'pt',
  romanian: 'ro',
  russian: 'ru',
  spanish: 'es',
  thai: 'th',
  turkish: 'tr',
  ukrainian: 'uk',
  vietnamese: 'vi'
};
const languageOf = (id: string, name: string) =>
  minimaxLanguages[id.split('_')[0]!.toLowerCase()] ?? (/\p{Script=Han}/u.test(name) ? 'zh' : 'en');
// Who it sounds like is in the name or the description, in Chinese or English.
const speakers = [
  ['child', /男童|女童/],
  ['woman', /女|姐|妹|奶奶|大婶|甜心|female|wom[ae]n|girl|lady|queen|princess|sister/i],
  ['man', /男|弟|少爷|青年|学长|大爷|male|man\b|boy|guy|santa/i]
] as const;
function described(id: string, name: string, description?: string, language = languageOf(id, name)): ServiceVoice {
  const told = `${id} ${name} ${description ?? ''}`;
  const speaker = speakers.find(([, words]) => words.test(told))?.[0];
  return { id, name, ...(description ? { description } : {}), language, ...(speaker ? { speaker } : {}) };
}
const unlisted = minimaxUnlisted.map(([id, name, language, description]) => described(id, name, description, language));
const offered = z.object({
  base_resp: z.object({ status_code: z.literal(0) }),
  system_voice: z
    .array(
      z.object({
        voice_id: z.string(),
        voice_name: z.string().nullish(),
        description: z.array(z.string()).nullish()
      })
    )
    .min(1)
});

export function minimaxSpeech({
  baseUrl,
  apiKey,
  model,
  voices,
  dailyCharacters,
  send = direct,
  failed: told
}: SpeechStep): ExternalSpeech {
  const target = new URL(baseUrl).href.replace(/\/+$/, '');
  const failed = speechFailure('minimax', told);
  const post = (path: string, body: unknown, signal: AbortSignal) =>
    send(target + path, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      redirect: 'error',
      signal,
      body: JSON.stringify(body)
    });
  // The voices every customer has. Cloned ones may be a real person's and are never asked for.
  async function list(): Promise<ServiceVoice[]> {
    const response = await post('/get_voice', { voice_type: 'system' }, AbortSignal.timeout(5000));
    const { system_voice: found } = offered.parse(JSON.parse((await limited(response)).toString('utf8')));
    const voices = found.map(({ voice_id: id, voice_name, description }) =>
      described(id, voice_name?.replace('音色', '').trim() || id, description?.[0])
    );
    const listed = new Set(voices.map(({ id }) => id));
    // The service starts with its oldest ones, which it does not describe.
    return [
      ...voices.filter(voice => voice.description),
      ...voices.filter(voice => !voice.description),
      ...unlisted.filter(({ id }) => !listed.has(id))
    ];
  }
  let listed: Promise<ServiceVoice[]> | undefined;
  return {
    service: 'minimax',
    target,
    config: () => `minimax/${model}/wav-24k-v1`,
    dailyCharacters,
    estimate: billedCharacters,
    defaults: voices,
    // Asked once per start. A failure is not kept, so the next one who looks asks again.
    voices() {
      listed ??= list().catch(error => {
        listed = undefined;
        failed('failed', { code: 'voices' });
        throw error;
      });
      return listed;
    },
    async synthesize(text, tone, voice, signal) {
      let response: Response;
      try {
        response = await post(
          '/t2a_v2',
          {
            model,
            text,
            stream: false,
            output_format: 'hex',
            voice_setting: { voice_id: voice, ...(expressions[tone] ?? expressions.warm) },
            audio_setting: { format: 'wav', sample_rate: 24000, channel: 1 }
          },
          signal
        );
      } catch (error) {
        const code = signal.aborted ? 'aborted' : networkCode(error);
        return neverSent(code) ? failed('cancelled', { code }, 0) : failed('unknown', { code });
      }
      const { status } = response;
      if (!response.ok) {
        void response.body?.cancel().catch(() => {});
        return status >= 500 || status === 408 ? failed('unknown', { status }) : failed('failed', { status }, 0);
      }
      let body: unknown;
      try {
        body = JSON.parse((await limited(response)).toString('utf8'));
      } catch {
        return failed('unknown', { status, code: signal.aborted ? 'aborted' : 'unreadable' });
      }
      const result = isObject(body) ? body : {};
      const code = isObject(result.base_resp) ? result.base_resp.status_code : undefined;
      if (typeof code !== 'number') return failed('unknown', { status, code: 'unreadable' });
      if (sensitive.has(code)) return failed('blocked', { status, code }, 0);
      if (refusals.has(code)) return failed('failed', { status, code }, 0);
      if (code !== 0) return failed('unknown', { status, code });
      const characters = billed(isObject(result.extra_info) ? result.extra_info.usage_characters : undefined);
      const audio = decode(isObject(result.data) ? result.data.audio : undefined);
      // It was made and charged, but nobody can play it.
      if (!audio) return failed('failed', { status, code: 'audio' }, characters);
      return { outcome: 'success', ...(characters === undefined ? {} : { characters }), audio };
    }
  };
}
