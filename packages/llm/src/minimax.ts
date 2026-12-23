import { logger } from '@meetmomo/momo-probe/log';
import { networkCode, neverSent } from './endpoint.js';

// Reading an approved reply aloud through MiniMax (MOMO-US-406). One request per reply, never repeated, and the whole
// recording comes back in one answer. The operator sets the address, the model and both voices.
export type SpeechStep = {
  baseUrl: string;
  apiKey: string;
  model: string;
  voices: readonly [string, string];
  // Billed characters per day for the whole server.
  dailyCharacters: number;
};
// `cancelled`: it never left. `unknown`: it may have been charged. `characters` is what the service billed, 0 when it
// refused, and absent when nobody knows.
export type Spoken = {
  outcome: 'success' | 'failed' | 'blocked' | 'cancelled' | 'unknown';
  characters?: number;
  audio?: Uint8Array<ArrayBuffer>;
};
export type ExternalSpeech = {
  // The address the user agreed to. It holds no key.
  target: string;
  // Names the service, the model and the sound settings on each request row.
  config: string;
  dailyCharacters: number;
  estimate: (text: string) => number;
  synthesize: (text: string, tone: string, voice: string, signal: AbortSignal) => Promise<Spoken>;
};

// Each tone of a reply keeps one emotion and one pace.
const expressions: Record<string, { emotion: string; speed: number }> = {
  warm: { emotion: 'calm', speed: 1 },
  bright: { emotion: 'happy', speed: 1.05 },
  gentle: { emotion: 'calm', speed: 0.9 }
};
// The profile keeps the names of the two local voices. Here they are only two places.
const slots = ['Serena', 'Vivian'];
// About five minutes of sound, sent as hexadecimal text inside JSON.
const maxResponse = 32 * 1024 * 1024;
// The service answers its own errors with HTTP 200 and a code in the body. Refusals are not charged.
// 2056 is a used-up plan.
const refusals = new Set([1002, 1004, 1008, 1039, 1042, 2013, 2049, 2056]);
const sensitive = new Set([1026, 1027]);

// A Chinese character counts as two, and punctuation as one, full-width or not: a real bill on 2026-12-23 matched. Kana and
// Hangul are assumed to count like Chinese. The bill replaces this estimate anyway.
const wide = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
export const billedCharacters = (text: string) => text.length + (text.match(wide)?.length ?? 0);

async function limited(response: Response) {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of response.body ?? []) {
    size += part.byteLength;
    if (size > maxResponse) throw new Error('speech response too large');
    parts.push(part);
  }
  return Buffer.concat(parts).toString('utf8');
}
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

function decode(value: unknown) {
  if (typeof value !== 'string' || value.length <= 88 || value.length % 2 || /[^0-9a-f]/i.test(value)) return;
  const audio = Buffer.from(value, 'hex');
  if (audio.toString('latin1', 0, 4) === 'RIFF' && audio.toString('latin1', 8, 12) === 'WAVE')
    return new Uint8Array(audio);
}

export function minimaxSpeech({ baseUrl, apiKey, model, voices, dailyCharacters }: SpeechStep): ExternalSpeech {
  const target = new URL(baseUrl).href.replace(/\/+$/, '');
  // Only a status or a code reaches the log. The service's own message can quote what was sent to it.
  const failed = (outcome: Spoken['outcome'], details: Record<string, unknown>, characters?: number): Spoken => {
    logger.warn('speech_request_failed', { service: 'minimax', ...details });
    return { outcome, ...(characters === undefined ? {} : { characters }) };
  };
  return {
    target,
    config: `minimax/${model}/wav-24k-v1`,
    dailyCharacters,
    estimate: billedCharacters,
    async synthesize(text, tone, voice, signal) {
      let response: Response;
      try {
        response = await fetch(`${target}/t2a_v2`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          redirect: 'error',
          signal,
          body: JSON.stringify({
            model,
            text,
            stream: false,
            output_format: 'hex',
            voice_setting: {
              voice_id: voices[slots.indexOf(voice)] ?? voices[0],
              ...(expressions[tone] ?? expressions.warm)
            },
            audio_setting: { format: 'wav', sample_rate: 24000, channel: 1 }
          })
        });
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
        body = JSON.parse(await limited(response));
      } catch {
        return failed('unknown', { status, code: signal.aborted ? 'aborted' : 'unreadable' });
      }
      const result = isObject(body) ? body : {};
      const code = isObject(result.base_resp) ? result.base_resp.status_code : undefined;
      if (typeof code !== 'number') return failed('unknown', { status, code: 'unreadable' });
      if (sensitive.has(code)) return failed('blocked', { status, code }, 0);
      if (refusals.has(code)) return failed('failed', { status, code }, 0);
      if (code !== 0) return failed('unknown', { status, code });
      const billed = isObject(result.extra_info) ? result.extra_info.usage_characters : undefined;
      const characters = Number.isSafeInteger(billed) && (billed as number) >= 0 ? (billed as number) : undefined;
      const audio = decode(isObject(result.data) ? result.data.audio : undefined);
      // It was made and charged, but nobody can play it.
      if (!audio) return failed('failed', { status, code: 'audio' }, characters);
      return { outcome: 'success', ...(characters === undefined ? {} : { characters }), audio };
    }
  };
}
