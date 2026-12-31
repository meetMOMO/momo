import {
  asUser,
  finishAttempt,
  finishSpeech,
  reserve,
  reserveSpeech,
  sql,
  type Outcome,
  type Transaction
} from '@meetmomo/momo-database';
import type { OutsideVoice, VoiceService } from '@meetmomo/momo-contract';
import type { ExternalSpeech } from '@meetmomo/momo-llm';
import { errorCode, logger } from '@meetmomo/momo-probe/log';
import { authorized, Denied, type Session, type Account } from './store.js';
import type { Engine } from './engine.js';
import { mlxSpeech } from './local-voice.js';
import { engineOf } from './places.js';
import { noteCall } from './steps.js';
import { watchClaim } from './watchdog.js';

// Who reads, with which voice and settings. `outside` is the service that gets the text.
type Reader = { voice: string; config: string; outside?: ExternalSpeech };
export const inService = (service: VoiceService, voice: string): OutsideVoice => `${service}/${voice}`;
export const nameIn = (voice: string) => voice.slice(voice.indexOf('/') + 1);

// The reader for a saved voice. One that nobody offers here falls back to the default.
export function reader(engine: Engine, saved?: string | null): Reader {
  const local = saved === 'Vivian' ? 'Vivian' : 'Serena';
  if (engine.externalSpeech) {
    const picked = engine.externalSpeech.find(({ service }) => saved?.startsWith(`${service}/`));
    const outside = picked ?? engine.externalSpeech[0];
    const voice = picked ? nameIn(saved!) : outside.defaults[local === 'Vivian' ? 1 : 0];
    return { voice: inService(outside.service, voice), config: outside.config(voice), outside };
  }
  return engine.localSpeech
    ? {
        voice: local,
        config: engine.localSpeech === '1.7b' ? 'qwen3-tts-1.7b-6bit-320ms-v1' : 'qwen3-tts-0.6b-8bit-320ms-v1'
      }
    : { voice: 'cmn', config: 'espeak-cmn-155-v1' };
}
export async function chosenReader(engine: Engine, tx: Transaction, user: string) {
  const [row] = (
    await tx.execute<{ voice: string | null }>(
      sql`select agent_profile->>'voice' as voice from relations where user_id=${user}`
    )
  ).rows;
  return reader(engine, row?.voice);
}

// A real voice reads a reply once, and only under the consent it was sent with. The synthetic receiver may repeat.
export const readsOnce = (engine: Engine) => !!(engine.localSpeech || engine.externalSpeech);
const receiver = ({ outside }: Reader) => outside?.target ?? null;
// Consent names one receiver. Another address, a voice of another service or one that moved off this machine needs a
// new one (MOMO-US-406, 411).
export const speechOn = (engine: Engine, a: Account, chosen: Reader) =>
  engine.channels.speech && a.speech && a.speech_target === receiver(chosen);

export type Synthesize = (text: string, signal: AbortSignal, tone: string, voice?: string) => Promise<Response>;
export const localVoice: Synthesize = (text, signal) =>
  fetch('http://speech:3000/synthesize', { method: 'POST', body: text, redirect: 'error', signal });
export async function speechConsent(engine: Engine, tx: Transaction, a: Account, enabled: boolean, shown?: string) {
  const target = enabled ? receiver(await chosenReader(engine, tx, a.user_id)) : null;
  // The page names the address it showed. The operator may have changed it since.
  if (target && shown !== target) throw new Denied(409);
  if (enabled === a.speech && target === a.speech_target) return;
  await tx.execute(
    sql`update accounts set speech=${enabled},speech_target=${target},speech_version=speech_version+1 where user_id=${a.user_id}`
  );
  await tx.execute(sql`update audio_requests set revoked_at=clock_timestamp() where revoked_at is null`);
}
// After a voice was saved. One of another service reads on only if the page showed where the text goes from now on.
// Otherwise nothing is sent anywhere until the user turns reading aloud on again.
export async function followVoice(engine: Engine, tx: Transaction, a: Account, shown?: string) {
  if (!a.speech) return;
  const target = receiver(await chosenReader(engine, tx, a.user_id));
  if (target !== a.speech_target) await speechConsent(engine, tx, a, target !== null && shown === target, shown);
}
function speechAttempted(tx: Transaction, turnId: string, consentVersion: number) {
  return tx.execute(sql`select 1 from call_attempts where purpose='speech'
    and operation like ${`${turnId}/%/${consentVersion}`} limit 1`);
}
export async function ticket(base: Engine, s: Session, reply: string) {
  const engine = await engineOf(base, s.user);
  return authorized(engine.db, s, async (tx, a) => {
    const chosen = await chosenReader(engine, tx, s.user);
    if (!speechOn(engine, a, chosen)) throw new Denied(404);
    const once = readsOnce(engine);
    const { voice, config } = chosen;
    const now = engine.clock();
    const [turn] = (
      await tx.execute<{
        id: string;
        reply_tone: string;
        committed_at: string;
      }>(sql`select t.id,t.reply_tone,t.committed_at from turns t join conversations c on c.id=t.conversation_id
    where channel_available('speech') and t.reply_id=${reply} and t.state='committed' and t.kind='normal' and t.removed_at is null and c.revoked_at is null
    ${once ? sql`and t.speech_version=${a.speech_version} and t.reply_tone is not null` : sql``}`)
    ).rows;
    if (!turn) throw new Denied(404);
    const [prior] = (
      await tx.execute<{
        id: string;
      }>(sql`select id from audio_requests where turn_id=${turn.id} and config=${config}
     ${once ? sql`` : sql`and voice=${voice}`}
     and consent_version=${a.speech_version} and expires_at>${now} and revoked_at is null and state in ('ready','streaming')`)
    ).rows;
    const sample = once ? { tone: turn.reply_tone, config, committedAt: Date.parse(turn.committed_at) } : {};
    if (prior) return { ...prior, ...sample };
    // Playback is single-use, even after a failed or expired stream. Never resubmit it for synthesis.
    if (once && (await speechAttempted(tx, turn.id, a.speech_version)).rowCount) throw new Denied(404);
    const id = crypto.randomUUID();
    await tx.execute(sql`insert into audio_requests(id,user_id,turn_id,consent_version,voice,config,created_at,expires_at)
    values(${id},${s.user},${turn.id},${a.speech_version},${voice},${config},${now},${new Date(+now + 60000)})`);
    return { id, ...sample };
  });
}
async function visible(engine: Engine, tx: Transaction, id: string, state: string) {
  if (!engine.channels.speech) throw new Denied(404);
  const [row] = (
    await tx.execute<{
      reply: string;
      reply_tone: string;
      turn_id: string;
      user_id: string;
      voice: string;
      config: string;
      speech_target: string | null;
    }>(sql`select t.user_id,t.reply,t.reply_tone,r.turn_id,r.voice,r.config,a.speech_target from audio_requests r join turns t on t.id=r.turn_id
 join accounts a on a.user_id=t.user_id join conversations c on c.id=t.conversation_id
 where channel_available('speech') and r.id=${id} and a.speech and a.speech_version=r.consent_version and r.state=${state}
 and r.revoked_at is null and r.expires_at>${engine.clock()} and c.revoked_at is null and t.state='committed' and t.kind='normal' and t.removed_at is null`)
  ).rows;
  if (!row || engine.admit(row.user_id) !== true) throw new Denied(404);
  // The ticket names its voice. The operator may have changed what stands behind it.
  const { config, outside } = reader(engine, row.voice);
  if (row.config !== config || row.speech_target !== (outside?.target ?? null)) throw new Denied(404);
  return { ...row, outside };
}
// For a call, which fetches the sound faster than it plays it (MOMO-US-603): whether the rest may still be heard.
export const mayGoOn = (engine: Engine, s: Session, id: string) =>
  authorized(
    engine.db,
    s,
    async tx => {
      const { rowCount } = await tx.execute(sql`select 1 from audio_requests r join turns t on t.id=r.turn_id
        join conversations c on c.id=t.conversation_id
        where r.id=${id} and r.revoked_at is null and t.removed_at is null and c.revoked_at is null`);
      if (!rowCount) throw new Denied(404);
    },
    'share'
  );
// A second or so at a time, so that withdrawing consent also stops the rest of a finished recording.
const sliceBytes = 64 * 1024;
function played(audio: Uint8Array<ArrayBuffer>) {
  let offset = 0;
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        controller.enqueue(audio.subarray(offset, (offset += sliceBytes)));
        if (offset >= audio.byteLength) controller.close();
      }
    },
    { highWaterMark: 0 }
  );
  return new Response(body, { headers: { 'Content-Type': 'audio/wav' } });
}
// Both return how to settle the claim, which only counts the first time.
type Settle = (outcome: Outcome, characters?: number) => Promise<unknown>;
async function reserveCall(
  engine: Engine,
  tx: Transaction,
  user: string,
  operation: string,
  config: string
): Promise<Settle> {
  const attempt = await reserve(tx, user, operation, 'speech', config, 1, engine.budget, engine.clock());
  if (typeof attempt === 'string') throw new Denied(409);
  return outcome => finishAttempt(engine.db, attempt, outcome);
}
async function reserveOutside(
  engine: Engine,
  { service, dailyCharacters, estimate }: ExternalSpeech,
  tx: Transaction,
  user: string,
  operation: string,
  config: string,
  text: string
): Promise<Settle> {
  const { timezone } = engine.budget;
  const claimed = await reserveSpeech(
    tx,
    user,
    service,
    operation,
    config,
    estimate(text),
    dailyCharacters,
    timezone,
    engine.clock()
  );
  if (claimed === 'exhausted') throw new Denied(409);
  return (outcome, characters) => finishSpeech(engine.db, claimed, outcome, characters);
}
export async function streamAudio(base: Engine, s: Session, id: string, client: AbortSignal): Promise<Response> {
  const engine = await engineOf(base, s.user);
  // Set as the text leaves. From then on, whoever stops listening does not make the request free.
  let sent = false;
  const { settle, outside } = await authorized(engine.db, s, async (tx, a) => {
    const turn = await visible(engine, tx, id, 'ready');
    const { voice, config, outside } = turn;
    if (readsOnce(engine) && (await speechAttempted(tx, turn.turn_id, a.speech_version)).rowCount)
      throw new Denied(404);
    const operation = `${turn.turn_id}/${voice}/${config}/${a.speech_version}`;
    const settle = outside
      ? await reserveOutside(engine, outside, tx, s.user, operation, config, turn.reply)
      : await reserveCall(engine, tx, s.user, operation, config);
    await tx.execute(sql`update audio_requests set state='streaming' where id=${id}`);
    return { settle, outside };
  });
  const stop = new AbortController();
  const timeout = AbortSignal.timeout(engine.speechTimeoutMs ?? engine.timeoutMs);
  const until = AbortSignal.any([client, stop.signal, timeout]);
  const watch = watchClaim(
    () => authorized(engine.db, s, tx => visible(engine, tx, id, 'streaming'), 'share'),
    until,
    engine.recheckMs
  );
  const signal = AbortSignal.any([until, watch.revoked]);
  const aborted = Promise.withResolvers<null>();
  let upstream: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let downstream: ReadableStreamDefaultController<Uint8Array> | undefined;
  let settlement: Promise<void> | undefined;
  function end(reason: 'success' | 'cancelled' | 'timeout' | 'interrupted') {
    if (settlement) return settlement;
    watch.stop();
    signal.removeEventListener('abort', onAbort);
    const outcome = reason === 'success' ? 'success' : reason === 'timeout' ? 'unknown' : 'cancelled';
    settlement = (async () => {
      // Without an answer from outside, nobody knows what a request that left was charged.
      if (outside) await (sent ? settle('unknown') : settle('cancelled', 0));
      else await settle(outcome);
      // Closing an already claimed ticket must also work after logout. Never read any reply here.
      await asUser(engine.db, s.user, tx =>
        tx.execute(sql`update audio_requests set state='finished' where id=${id} and state='streaming'`)
      );
      if (readsOnce(engine) && (reason === 'timeout' || reason === 'interrupted'))
        downstream?.error(new Error('speech interrupted'));
      else downstream?.close();
    })().catch(error => {
      logger.warn('speech_settlement_failed', { error: errorCode(error) });
      downstream?.error(new Error('speech unavailable'));
    });
    stop.abort();
    // A stalled receiver's cancellation promise must not hold the ticket or client open.
    if (reason !== 'success') void upstream?.cancel().catch(() => {});
    return settlement;
  }
  function onAbort() {
    // With backpressure there may never be another pull, even after the first bytes arrived.
    aborted.resolve(null);
    void end(timeout.aborted ? 'timeout' : 'cancelled');
  }
  if (signal.aborted) onAbort();
  else signal.addEventListener('abort', onAbort, { once: true });
  try {
    await engine.beforeDispatch?.('speech');
    const { pending } = await authorized(engine.db, s, async tx => {
      const row = await visible(engine, tx, id, 'streaming');
      signal.throwIfAborted();
      sent = !!outside;
      const pending = outside
        ? outside.synthesize(row.reply, row.reply_tone, nameIn(row.voice), signal).then(async spoken => {
            // Settled by what the service said, whether or not anyone still listens.
            await settle(spoken.outcome, spoken.characters);
            noteCall(engine, 'speech', outside.service, spoken.outcome, signal);
            return spoken.audio ? played(spoken.audio) : new Response(null, { status: 503 });
          })
        : engine.synthesize
          ? engine.synthesize(row.reply, signal, row.reply_tone, row.voice)
          : engine.localSpeech
            ? mlxSpeech(engine.localSpeech, row.reply, row.reply_tone, signal, row.voice)
            : localVoice(row.reply, signal, row.reply_tone);
      return {
        pending: pending
          .then(response => {
            if (
              signal.aborted ||
              !response.ok ||
              !response.body ||
              response.headers.get('content-type') !== 'audio/wav'
            ) {
              void response.body?.cancel().catch(() => {});
              return null;
            }
            upstream = response.body.getReader();
            return upstream;
          })
          .catch(() => null)
      };
    });
    const reader = await Promise.race([pending, aborted.promise]);
    if (!reader) throw new Error('speech unavailable');
    await authorized(engine.db, s, tx => visible(engine, tx, id, 'streaming'));
    signal.throwIfAborted();
    const stream = new ReadableStream<Uint8Array>(
      {
        start(controller) {
          downstream = controller;
        },
        async pull(controller) {
          if (settlement) return settlement;
          try {
            const part = await reader.read();
            if (settlement) return settlement;
            if (part.done) return end('success');
            await authorized(engine.db, s, async tx => {
              await visible(engine, tx, id, 'streaming');
              signal.throwIfAborted();
              controller.enqueue(part.value);
            });
          } catch (error) {
            return end(error instanceof Denied ? 'cancelled' : 'interrupted');
          }
        },
        cancel() {
          downstream = undefined;
          return end('cancelled');
        }
      },
      { highWaterMark: 0 }
    );
    return new Response(stream, {
      headers: {
        'Content-Type': 'audio/wav',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff'
      }
    });
  } catch (error) {
    await end('cancelled');
    throw error;
  }
}
