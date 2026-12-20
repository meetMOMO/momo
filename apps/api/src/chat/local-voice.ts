import type { Engine } from './engine.js';
import { authorized, Denied, type Session } from './store.js';
import { watchClaim } from './watchdog.js';

export type SpeechModel = '1.7b' | '0.6b';
export type Transcribe = (pcm: Uint8Array<ArrayBuffer>, signal: AbortSignal) => Promise<string>;

// Only the developer stack mounts this receiver. Never accept a client-supplied host, URL or model.
const origin = 'http://host.docker.internal:4876';
const maxBytes = 90 * 16_000 * 4;
const binary = 'application/octet-stream';
const headers = { 'X-Momo': 'local-voice', 'Cache-Control': 'no-store' };

export const mlxTranscribe: Transcribe = async (pcm, signal) => {
  const response = await fetch(origin + '/transcribe', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': binary },
    body: pcm,
    redirect: 'error',
    signal
  });
  if (!response.ok) throw new Denied(503);
  const value = (await response.json()) as { text?: unknown };
  if (typeof value?.text !== 'string') throw new Denied(503);
  // Preserve the whole utterance. The client rejects over-limit results before appending or sending.
  return value.text;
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

export async function transcribe(engine: Engine, session: Session, request: Request): Promise<Response> {
  const voice = engine.transcribe;
  if (!voice) throw new Denied(404);
  const check = () => authorized(engine.db, session, async (_, account) => account.data_version, 'share');
  const version = await check();
  const reject = (status: number) => Response.json({ error: 'invalid_audio' }, { status });
  if (request.headers.get('Content-Type') !== binary || !request.body) return reject(400);
  if (Number(request.headers.get('Content-Length')) > maxBytes) return reject(413);
  // Enforce the limit while reading, including chunked requests with no Content-Length.
  const chunks = [];
  let size = 0;
  for await (const chunk of request.body) {
    size += chunk.byteLength;
    if (size > maxBytes) return reject(413);
    chunks.push(chunk);
  }
  if (!size || size % 4) return reject(400);
  const verify = async () => {
    if (version !== (await check()) || !engine.admit(session.user)) throw new Denied(401);
  };
  const pcm = Buffer.concat(chunks);
  chunks.length = 0;
  const timeout = AbortSignal.timeout(30_000);
  const until = AbortSignal.any([request.signal, timeout]);
  const watch = watchClaim(verify, until, engine.recheckMs);
  const signal = AbortSignal.any([until, watch.revoked]);
  try {
    for (let i = 0; i < size; i += 4) if (!Number.isFinite(pcm.readFloatLE(i))) return reject(400);
    await verify();
    signal.throwIfAborted();
    const text = await voice(pcm, signal);
    await verify();
    signal.throwIfAborted();
    return Response.json({ text }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    if (timeout.aborted) return Response.json({ error: 'timeout' }, { status: 504 });
    throw error;
  } finally {
    watch.stop();
    pcm.fill(0);
  }
}
