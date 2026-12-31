import { z } from 'zod';
import { voiceMoods, type ExternalService, type VoiceMood } from '@meetmomo/momo-contract';
import { logger } from '@meetmomo/momo-probe/log';
import type { ExternalStep } from './chat-completions.js';
import { direct, endpointProblem, networkCode, neverSent, serviceAt } from './endpoint.js';
import type { Failure } from './provider.js';

// Turning one recording into text through an outside service (D-23). One request per recording, never repeated.
// `cancelled`: it never left. `unknown`: it may have been charged. `text` is there only after a success, and is empty
// when nobody spoke.
export type Heard = {
  outcome: 'success' | 'failed' | 'blocked' | 'cancelled' | 'unknown';
  text?: string;
  // How it sounded, when the service says so (MOMO-US-021).
  mood?: VoiceMood;
  tokens?: { input: number; output: number };
};
export type ExternalTranscription = {
  // Who receives the recording. The page names it before anyone speaks.
  service: ExternalService;
  // Names the service, the model and the sound settings on each request row.
  config: string;
  transcribe: (pcm: Uint8Array, signal: AbortSignal) => Promise<Heard>;
};

const rate = 16_000;
const count = z.number().int().nonnegative();
const answer = z.object({
  choices: z.tuple([
    z.object({
      finish_reason: z.string(),
      message: z.object({ content: z.string(), annotations: z.unknown().optional() })
    })
  ]),
  usage: z.object({ prompt_tokens: count, completion_tokens: count }).nullish()
});
// Alibaba Cloud adds this to every transcript without being asked. An answer without it, or with a word nobody knows, is
// still a good transcript.
const sounded = z.object({ type: z.literal('audio_info'), emotion: z.enum(voiceMoods) });
const moodOf = (annotations: unknown) =>
  Array.isArray(annotations) ? annotations.flatMap(a => sounded.safeParse(a).data?.emotion ?? [])[0] : undefined;
const failure = z.object({ error: z.object({ code: z.string().nullish() }).nullish() });

// The page sends 32-bit samples. The service reads files, and 16 bits hold everything a microphone gives.
function wav(pcm: Uint8Array) {
  const samples = pcm.byteLength / 4;
  const from = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const file = Buffer.alloc(44 + samples * 2);
  file.write('RIFF', 0, 'latin1');
  file.writeUInt32LE(36 + samples * 2, 4);
  file.write('WAVEfmt ', 8, 'latin1');
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20);
  file.writeUInt16LE(1, 22);
  file.writeUInt32LE(rate, 24);
  file.writeUInt32LE(rate * 2, 28);
  file.writeUInt16LE(2, 32);
  file.writeUInt16LE(16, 34);
  file.write('data', 36, 'latin1');
  file.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++)
    file.writeInt16LE(Math.round(Math.max(-1, Math.min(1, from.readFloatLE(i * 4))) * 32767), 44 + i * 2);
  return file;
}

export function chatTranscription({
  baseUrl,
  apiKey,
  model,
  send = direct,
  failed: told
}: ExternalStep): ExternalTranscription {
  if (endpointProblem(baseUrl) || !apiKey || !model) throw new Error('Invalid external transcription step');
  const base = new URL(baseUrl).href.replace(/\/+$/, '');
  const service = serviceAt(base);
  // Only a status or a code reaches the log. The service's own message can quote what was sent to it.
  const failed = (outcome: Heard['outcome'], details: Failure & { path?: string }): Heard => {
    logger.warn('transcription_failed', { service, ...details });
    told?.(details);
    return { outcome };
  };
  return {
    service,
    config: `${service}/${model}/wav-16k-v1`,
    async transcribe(pcm, signal) {
      const file = wav(pcm);
      const data = `data:audio/wav;base64,${file.toString('base64')}`;
      file.fill(0);
      let response: Response;
      try {
        response = await send(`${base}/chat/completions`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          redirect: 'error',
          signal,
          body: JSON.stringify({
            model,
            messages: [{ role: 'user', content: [{ type: 'input_audio', input_audio: { data } }] }],
            stream: false,
            // Numbers stay the way they were said. Only Alibaba Cloud knows this option.
            ...(service === 'aliyun' ? { asr_options: { enable_itn: false } } : {})
          })
        });
      } catch (error) {
        const code = signal.aborted ? 'aborted' : networkCode(error);
        return failed(neverSent(code) ? 'cancelled' : 'unknown', { code });
      }
      const { status } = response;
      let body: unknown;
      try {
        body = await response.json();
      } catch {
        if (response.ok) return failed('unknown', { status, code: signal.aborted ? 'aborted' : 'unreadable' });
      }
      if (!response.ok) {
        const found = failure.safeParse(body).data?.error?.code;
        const code = found && /^[\w.-]{1,64}$/.test(found) ? found : undefined;
        if (code && /^data_?inspection_?failed$/i.test(code)) return failed('blocked', { status, code });
        return failed(status >= 500 || status === 408 ? 'unknown' : 'failed', { status, code });
      }
      const result = answer.safeParse(body);
      if (!result.success)
        return failed('failed', { status, code: 'unreadable', path: result.error.issues[0]?.path.join('.') });
      const [{ finish_reason: reason, message }] = result.data.choices;
      const { usage } = result.data;
      const tokens = usage ? { tokens: { input: usage.prompt_tokens, output: usage.completion_tokens } } : {};
      if (reason === 'content_filter') return { ...failed('blocked', { status, code: reason }), ...tokens };
      // Half a sentence can mean the opposite, so a cut-off transcript is not used.
      if (reason !== 'stop') return { ...failed('failed', { status, code: 'unfinished' }), ...tokens };
      const text = message.content.trim();
      const mood = text ? moodOf(message.annotations) : undefined;
      return { outcome: 'success', text, ...(mood && { mood }), ...tokens };
    }
  };
}
