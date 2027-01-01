import { voiceMoods, type SpeakerModel, type Transcript } from '@meetmomo/momo-contract';
import { finishAttempt, reserve, type Outcome } from '@meetmomo/momo-database';
import type { Engine } from './engine.js';
import { engineOf } from './places.js';
import { noteCall } from './steps.js';
import { authorized, Denied, type Session } from './store.js';
import { watchClaim } from './watchdog.js';
import { logger } from '@meetmomo/momo-probe/log';

export type SpeechModel = '1.7b' | '0.6b';
export type Transcribe = (pcm: Uint8Array<ArrayBuffer>, signal: AbortSignal) => Promise<Transcript>;
type SpeakerResult = { model: SpeakerModel; embedding: number[] };
export type SpeakerEmbedding = (
  pcm: Uint8Array<ArrayBuffer>,
  signal: AbortSignal,
  model: SpeakerModel
) => Promise<SpeakerResult>;

// The developer stack uses the Mac service. The server profile supplies its own validated private origin, or hands
// recordings to an outside service.
const origin = 'http://host.docker.internal:4876';
const maxBytes = 90 * 16_000 * 4;
const binary = 'application/octet-stream';
const headers = { 'X-Momo': 'local-voice', 'Cache-Control': 'no-store' };

export function selfHostedTranscribe(asrOrigin: string): Transcribe {
  return async (pcm, signal) => {
    const response = await fetch(asrOrigin + '/transcribe', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': binary },
      body: pcm,
      redirect: 'error',
      signal
    });
    if (!response.ok) throw new Denied(503);
    // An answer that cannot be read is a fault of the service, not of what was asked.
    const value = (await response.json().catch(() => signal.throwIfAborted())) as
      { text?: unknown; mood?: unknown } | undefined;
    if (typeof value?.text !== 'string') throw new Denied(503);
    // Preserve the whole utterance. The client rejects over-limit results before appending or sending.
    // How it sounded comes along when the service has a model for that (MOMO-US-021). Anything unknown is left out.
    const mood = voiceMoods.find(known => known === value.mood);
    return { text: value.text, ...(mood && { mood }) };
  };
}
export const mlxTranscribe = selfHostedTranscribe(origin);

// The receiver must identify the actual loaded model, even when the embedding dimension is identical.
export const mlxSpeakerEmbedding: SpeakerEmbedding = async (pcm, signal, model) => {
  const response = await fetch(origin + '/speaker-embedding', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': binary, 'X-Momo-Speaker-Model': model },
    body: pcm,
    cache: 'no-store',
    redirect: 'error',
    signal
  });
  if (!response.ok) throw new Denied(503);
  const value = (await response.json().catch(() => null)) as Partial<SpeakerResult> | null;
  if (value?.model !== model || !Array.isArray(value.embedding)) {
    if (Array.isArray(value?.embedding)) value.embedding.fill(0);
    throw new Denied(503);
  }
  return { model, embedding: value.embedding };
};

export function mlxSpeech(model: SpeechModel, text: string, tone: string, signal: AbortSignal, voice?: string) {
  const body = { text, tone, model, ...(voice && voice !== 'Serena' ? { voice } : {}) };
  return fetch(origin + '/synthesize', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    redirect: 'error',
    signal
  });
}

export async function speakerEmbedding(engine: Engine, session: Session, request: Request): Promise<Response> {
  const embed = engine.speakerEmbedding;
  const model = engine.speakerModel;
  if (!engine.transcribe || !model || !embed) throw new Denied(404);
  return processPcm(
    engine,
    session,
    request,
    async (pcm, signal) => {
      const result = await embed(pcm, signal, model);
      // Validate the wire values as Float32 before allowing the browser to compare vectors.
      const vector = result?.embedding;
      if (
        result?.model !== model ||
        !Array.isArray(vector) ||
        vector.length !== 192 ||
        !vector.every(value => typeof value === 'number' && Number.isFinite(Math.fround(value))) ||
        !vector.some(value => Math.fround(value) !== 0)
      ) {
        if (Array.isArray(vector)) vector.fill(0);
        throw new Denied(503);
      }
      return { model, embedding: vector };
    },
    model
  );
}

export async function transcribe(base: Engine, session: Session, request: Request): Promise<Response> {
  const engine = await engineOf(base, session.user);
  const own = engine.transcribe;
  const outside = engine.externalTranscription;
  if (!own && !outside) throw new Denied(404);
  return processPcm(engine, session, request, async (pcm, signal) =>
    own ? transcribeHere(engine, own, pcm, signal) : transcribeOutside(engine, session, outside!, pcm, signal)
  );
}

async function transcribeHere(engine: Engine, own: Transcribe, pcm: Uint8Array<ArrayBuffer>, signal: AbortSignal) {
  const note = (outcome: Outcome) => noteCall(engine, 'transcription', 'own', outcome, signal);
  try {
    const heard = await own(pcm, signal);
    note('success');
    return heard;
  } catch (error) {
    // `Denied` is an answer we cannot use. Anything else means that nobody answered.
    note(error instanceof Denied ? 'unknown' : 'cancelled');
    throw error;
  }
}
// Every recording that leaves is written down first: it counts toward the day's limit, and a deletion names who got it.
async function transcribeOutside(
  engine: Engine,
  session: Session,
  outside: NonNullable<Engine['externalTranscription']>,
  pcm: Uint8Array<ArrayBuffer>,
  signal: AbortSignal
): Promise<Transcript> {
  const attempt = await authorized(engine.db, session, (tx, account) =>
    reserve(
      tx,
      account.user_id,
      `transcription/${crypto.randomUUID()}`,
      'transcription',
      outside.config,
      1,
      engine.budget,
      engine.clock()
    )
  );
  if (typeof attempt === 'string') {
    logger.warn('transcription_refused', { reason: attempt });
    throw new Denied(429);
  }
  const { outcome, text, mood, tokens } = await outside.transcribe(pcm, signal);
  await finishAttempt(engine.db, attempt, outcome, tokens);
  noteCall(engine, 'transcription', outside.service, outcome, signal);
  if (text === undefined) throw new Denied(503);
  return { text, ...(mood && { mood }) };
}

// Who hears a recording. Whoever records names it first, and an agreement with one is none with another.
export const hearsWith = (engine: Engine) =>
  engine.transcribe ? 'momo' : (engine.externalTranscription?.service ?? undefined);
// One utterance of a call (MOMO-US-603). It goes to the same receiver as a recording from the page and stops with the
// login. The samples are wiped whatever happens.
export async function hear(
  base: Engine,
  session: Session,
  samples: Float32Array<ArrayBuffer>,
  until: AbortSignal,
  agreed?: string
): Promise<Transcript> {
  const pcm = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
  try {
    const engine = await engineOf(base, session.user);
    const own = engine.transcribe;
    const outside = engine.externalTranscription;
    // Somebody else listens since this call began, and nobody was told.
    if ((!own && !outside) || (agreed && agreed !== hearsWith(engine))) throw new Denied(404);
    const signal = AbortSignal.any([until, AbortSignal.timeout(30_000)]);
    await authorized(engine.db, session, async () => {}, 'share');
    signal.throwIfAborted();
    const heard = await (own
      ? transcribeHere(engine, own, pcm, signal)
      : transcribeOutside(engine, session, outside!, pcm, signal));
    return { ...heard, text: heard.text.trim() };
  } finally {
    samples.fill(0);
  }
}

// A recording is in memory from its first byte until it was heard. 90 seconds are 5.8 MB, the same again while the parts
// are joined, and 14.4 MB more when it goes to an outside service (a WAV file, its Base64, the request and its bytes). The
// API needs up to 180 MB without any and may use 512 MB (deploy/server/compose.yaml): 180 + 8 × 26 = 388 MB, and the rest
// is for calls. An account has two, because the page sends the next words of a call while the last ones are being heard.
const places = { account: 2, all: 8 };
const taken = new Map<string, number>();
function takePlace(user: string) {
  const own = taken.get(user) ?? 0;
  const all = [...taken.values()].reduce((sum, count) => sum + count, 0);
  if (own >= places.account || all >= places.all) {
    logger.warn('transcription_refused', { reason: own >= places.account ? 'account_busy' : 'all_busy' });
    return;
  }
  taken.set(user, own + 1);
  return () => {
    const left = taken.get(user)! - 1;
    if (left) taken.set(user, left);
    else taken.delete(user);
  };
}

type PcmProcessor = (pcm: Uint8Array<ArrayBuffer>, signal: AbortSignal) => Promise<Transcript | SpeakerResult>;

async function processPcm(
  engine: Engine,
  session: Session,
  request: Request,
  process: PcmProcessor,
  model?: SpeakerModel
): Promise<Response> {
  const check = () => authorized(engine.db, session, async (_, account) => account.data_version, 'share');
  const version = await check();
  const reject = (status: number) => Response.json({ error: 'invalid_audio' }, { status });
  if (request.headers.get('Content-Type') !== binary || !request.body) return reject(400);
  const length = request.headers.get('Content-Length');
  if (length !== null && !/^\d+$/.test(length)) return reject(400);
  if (Number(length) > maxBytes) return reject(413);
  const verify = async () => {
    if (version !== (await check()) || !engine.admit(session.user)) throw new Denied(401);
    if (model && (!engine.transcribe || !engine.speakerEmbedding || model !== engine.speakerModel))
      throw new Denied(404);
  };
  const leave = takePlace(session.user);
  // Free again in seconds, unlike the 429 of a daily limit, so the phone API can tell an app to try again.
  if (!leave)
    return Response.json({ error: 'busy' }, { status: 429, headers: { 'Cache-Control': 'private, no-store' } });
  const timeout = AbortSignal.timeout(model ? 5_000 : 30_000);
  const until = AbortSignal.any([request.signal, timeout]);
  const watch = watchClaim(verify, until, engine.recheckMs);
  const signal = AbortSignal.any([until, watch.revoked]);
  const reader = request.body.getReader();
  const cancelRead = () => void reader.cancel().catch(() => {});
  signal.addEventListener('abort', cancelRead, { once: true });
  const chunks: Uint8Array[] = [];
  let pcm: Buffer<ArrayBuffer> | undefined;
  let result: Transcript | SpeakerResult | undefined;
  try {
    signal.throwIfAborted();
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.byteLength;
      if (size > maxBytes) return reject(413);
    }
    signal.throwIfAborted();
    if (!size || size % 4 || (length !== null && Number(length) !== size)) return reject(400);
    pcm = Buffer.concat(chunks);
    for (const chunk of chunks) chunk.fill(0);
    chunks.length = 0;
    let nonzero = false;
    for (let i = 0; i < size; i += 4) {
      const sample = pcm.readFloatLE(i);
      if (!Number.isFinite(sample) || (model && Math.abs(sample) > 1)) return reject(400);
      if (sample !== 0) nonzero = true;
    }
    if (model && !nonzero) return reject(400);
    await verify();
    signal.throwIfAborted();
    result = await process(pcm, signal);
    await verify();
    signal.throwIfAborted();
    return Response.json(result, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    if (timeout.aborted) return Response.json({ error: 'timeout' }, { status: 504 });
    if (watch.revoked.aborted) throw new Denied(401);
    throw error;
  } finally {
    leave();
    watch.stop();
    signal.removeEventListener('abort', cancelRead);
    cancelRead();
    reader.releaseLock();
    pcm?.fill(0);
    for (const chunk of chunks) chunk.fill(0);
    if (result && 'embedding' in result) result.embedding.fill(0);
  }
}
