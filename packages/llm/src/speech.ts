import type { Voice, VoiceService } from '@meetmomo/momo-contract';
import { logger } from '@meetmomo/momo-probe/log';
import type { Failure } from './provider.js';

// Reading an approved reply aloud through an outside service (MOMO-US-406, 411). One request per reply, never repeated,
// and the whole recording comes back in one answer. The operator sets the address, and the account picks the voice.

// `cancelled`: it never left. `unknown`: it may have been charged. `characters` is what the service billed, 0 when it
// refused, and absent when nobody knows.
export type Spoken = {
  outcome: 'success' | 'failed' | 'blocked' | 'cancelled' | 'unknown';
  characters?: number;
  audio?: Uint8Array<ArrayBuffer>;
};
// `id` is the service's own name for the voice.
export type ServiceVoice = Omit<Voice, 'id'> & { id: string };
export type ExternalSpeech = {
  service: VoiceService;
  // The address the user agreed to. It holds no key.
  target: string;
  // Billed characters per day for the whole server.
  dailyCharacters: number;
  estimate: (text: string) => number;
  // Read with these until the account picks a voice: the first, and the second for accounts that once chose Vivian.
  defaults: readonly [string, string];
  // Names the service, the model and the sound settings on each request row.
  config: (voice: string) => string;
  voices: () => Promise<readonly ServiceVoice[]>;
  synthesize: (text: string, tone: string, voice: string, signal: AbortSignal) => Promise<Spoken>;
};

// A Chinese character counts as two, and punctuation as one, full-width or not. Real bills of both services matched, on
// 2026-12-23 and 2026-12-24. Kana and Hangul are assumed to count like Chinese. The bill replaces this estimate anyway.
const wide = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
export const billedCharacters = (text: string) => text.length + (text.match(wide)?.length ?? 0);

// Only a status or a code reaches the log. The service's own message can quote what was sent to it.
export const speechFailure =
  (service: VoiceService, told?: (failure: Failure) => void) =>
  (outcome: Spoken['outcome'], details: Failure, characters?: number): Spoken => {
    logger.warn('speech_request_failed', { service, ...details });
    told?.(details);
    return { outcome, ...(characters === undefined ? {} : { characters }) };
  };

// About five minutes of sound, even when it is sent as hexadecimal text inside JSON.
const maxResponse = 32 * 1024 * 1024;
export async function limited(response: Response) {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of response.body ?? []) {
    size += part.byteLength;
    if (size > maxResponse) throw new Error('speech response too large');
    parts.push(part);
  }
  return Buffer.concat(parts);
}
export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;
export const billed = (value: unknown) =>
  Number.isSafeInteger(value) && (value as number) >= 0 ? (value as number) : undefined;

// A WAV file with sound in it.
export function playable(file: Buffer) {
  if (file.length <= 44 || file.toString('latin1', 0, 4) !== 'RIFF' || file.toString('latin1', 8, 12) !== 'WAVE')
    return;
  const audio = new Uint8Array(file);
  // A file written while it was still being spoken claims to be hours long. The player would show and wait for that.
  if (file.toString('latin1', 36, 40) === 'data') {
    const header = new DataView(audio.buffer);
    header.setUint32(4, audio.length - 8, true);
    header.setUint32(40, audio.length - 44, true);
  }
  return audio;
}
