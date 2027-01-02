import { setTimeout as delay } from 'node:timers/promises';
import { endsCall } from '@meetmomo/momo-core';
import { sql, type Transaction } from '@meetmomo/momo-database';
import type { Kind, Transcript, VoiceMood } from '@meetmomo/momo-contract';
import { errorCode, logger } from '@meetmomo/momo-probe/log';
import { requireAdmission, type Engine } from '../chat/engine.js';
import { sharesNotices } from '../chat/places.js';
import { hear, hearsWith } from '../chat/local-voice.js';
import { mayGoOn, streamAudio, ticket } from '../chat/speech.js';
import {
  authorized,
  cancelTurns,
  conversation,
  Denied,
  Refused,
  startConversation,
  type Limits,
  type Session
} from '../chat/store.js';
import { submitTurn } from '../chat/submit.js';
import { watchClaim } from '../chat/watchdog.js';
import { maxSpeechSamples, speechDetector } from './detector.js';
import { frameMs, hearRate, opusReader, opusWriter } from './opus.js';
import { ahead, frames, wholeFile } from './sound.js';
import type { CallMusic } from '../skills/music.js';

// One call, whatever it comes in on (MOMO-US-603). It takes Opus packets and “start, finished talking, stop”, and gives
// back states, texts, sound and reasons. It knows no wire format: a device and a phone each have an adapter that
// translates, so both hear, check, answer and stop in the same way (D-27).
// What is heard goes the same way as a typed message. Nothing is kept of the sound, and only an approved, stored reply
// is ever spoken.
export type Listening = 'auto' | 'manual' | 'realtime';
export type CallState = 'listening' | 'thinking' | 'speaking';
export type CallProblem =
  | 'no_speech'
  | 'too_long'
  | 'text_too_long'
  | 'busy'
  | 'transcription_failed'
  | 'transcription_limit'
  | 'not_sent'
  | 'notice_needed'
  | 'no_reply'
  | 'speech_failed'
  | 'speech_off'
  | 'speech_limit';
export type CallEnd = 'hangup' | 'elsewhere' | 'login_ended' | 'idle' | 'flood' | 'dropped' | 'shutdown';
export type Quiet = 'done' | 'interrupted' | 'failed' | 'off';
export type Replied = { id: string; text: string; kind: Kind; tone: string | null };
export type CallSink = {
  // `thinking` comes with the number the message is stored under, before anything is stored. Whoever loses the
  // connection can ask for that number afterwards (MOMO-US-605).
  state(state: CallState, message?: string): void;
  heard(message: string, text: string): void;
  replied(message: string, reply: Replied): void;
  // Sound follows until `quiet`. A reply without any sound only gets `quiet`. `more`: the next sentence comes at once.
  speaking(message: string, text: string, tone: string | null): void;
  sound(frame: Uint8Array): void;
  quiet(message: string, why: Quiet, more: boolean): void;
  problem(code: CallProblem, message?: string): void;
  end(why: CallEnd): void;
  // For how long nothing came from the other side. Only where a lost connection can be taken up again.
  readonly silentMs?: number;
};
// A fixed sentence that is not a chat reply. `audio` is a recording from our own disk.
export type Notice = { text: string; audio?: Uint8Array };
// Said before an answer. `told` is called once it was heard to its end. Until then it stays due.
export type Opening = Notice & { told(): Promise<void> | void };
export type CallOptions = {
  // The receiver of recordings the user was shown when they agreed.
  agreed: string | null;
  // Continue this conversation. Otherwise the call picks the last one this login started, or a new one.
  conversation?: string;
  idleMs?: number;
  // Read for every message, so a switch works from the next sentence on.
  limits?: (tx: Transaction) => Promise<Limits>;
  // Takes a sentence that is an instruction for the device and not a message. Returns what to say about it.
  command?: (text: string) => Promise<Notice | undefined>;
  // Said before the answer when it is due: that this is an AI, or that it is time for a rest.
  opening?: (text: string) => Promise<Opening | undefined>;
  // Said instead of an answer while the notice everyone agrees to has changed (MOMO-US-503).
  unagreed?: (text: string) => Promise<Notice | undefined>;
  // The recording of a reply that is a fixed notice. Without it such a reply is only shown.
  notice?: (reply: Replied) => Promise<Notice | undefined>;
  // The music of this device or phone (MOMO-US-702). It plays whenever nobody is talking.
  music?: CallMusic;
};
export class CallRefused extends Error {
  constructor(readonly code: 'recording_unavailable' | 'recording_consent' | 'busy') {
    super(code);
  }
}

const newConversationMs = 30 * 60_000;
const replyMs = 120_000;
// The other side holds this much sound at most, so that stopping is heard at once.
const leadFrames = 5;
const maxWaiting = 3;
// No sound for this long means that nobody is talking, whatever was said last.
const stalledMs = 2000;
// How long something without a recording stays on the screen before the answer replaces it.
const readMs = 3000;
// The last words are still on their way through the other side's buffer when the call ends.
const farewellMs = 400;
const lastWordsMs = 10_000;
const wake = Symbol('wake');
const isHelp = ({ kind }: Replied) => kind !== 'normal' && kind !== 'safe';
async function* each<T>(items: T[]) {
  yield* items;
}

export type Call = ReturnType<typeof startCall>;
function startCall(
  engine: Engine,
  session: Session,
  options: CallOptions,
  first: CallSink,
  run: (user: string, urgent?: boolean) => void,
  // The messages that are being worked on, for whoever asks what became of one.
  underway: Set<string>
) {
  const { db } = engine;
  const ended = new AbortController();
  const gone = Promise.withResolvers<void>();
  let sink: CallSink | undefined = first;
  let why: CallEnd | undefined;
  let mode: Listening | undefined;
  let speaking: AbortController | undefined;
  // What is being said is an ordinary answer or what comes before one, and not help.
  let ordinary = false;
  // Something can be heard right now. Before that, sound is only being fetched.
  let audible = false;
  // A song is on its way or being heard.
  let singing = false;
  // Stopped by hand or by talking over it. It stays quiet until the next sentence was answered.
  let hushed = false;
  // The detector heard a beginning and no end yet.
  let begun = false;
  // The connection was lost in the middle of a sentence. Nobody has said so yet.
  let cut = false;
  // What came of the latest sentence. It may have gone to a connection that was already dead, so whoever takes the call
  // up again is told once more (MOMO-US-612).
  let told: ((to: CallSink) => void)[] = [];
  let lastSound = -Infinity;
  // Counts the connections this call has had.
  let connection = 0;
  let detector: ReturnType<typeof speechDetector> | undefined;
  let held: Int16Array[] = [];
  let heldLength = 0;
  let waiting = 0;
  let queue = Promise.resolve();
  let hearing: Promise<unknown> = Promise.resolve();
  // The message that said “不聊了” or a goodbye (MOMO-US-015). The call ends after its answer.
  let leaving: string | undefined;
  // It was answered. What is still said is stored and checked, but only help gets an answer.
  let closing = false;
  const read = opusReader();
  const write = opusWriter();
  const started = performance.now();
  let lastSpeech = started;
  let soundMs = 0;
  let broken = 0;

  // The login, the account and the admission are looked at again and again, so a call ends soon after any of them.
  let refused: unknown;
  const watch = watchClaim(
    () =>
      authorized(db, session, async () => requireAdmission(engine, session.user), 'share').catch((error: unknown) => {
        refused = error;
        throw error;
      }),
    ended.signal,
    3000
  );
  // A paused channel is no reason to log in again.
  watch.revoked.addEventListener(
    'abort',
    () => end(refused instanceof Denied && refused.status === 503 ? 'shutdown' : 'login_ended'),
    { once: true }
  );
  const idle = setInterval(() => {
    if (!waiting && !speaking && performance.now() - lastSpeech > (options.idleMs ?? 120_000)) end('idle');
  }, 5000);

  function end(reason: CallEnd) {
    if (why) return;
    why = reason;
    clearInterval(idle);
    watch.stop();
    ended.abort();
    detector?.reset();
    letGo();
    options.music?.leave();
    told = [];
    sink?.end(reason);
    sink = undefined;
    gone.resolve();
  }
  function tell(what: (to: CallSink) => void) {
    told.push(what);
    if (sink) what(sink);
  }
  const failed = (code: CallProblem, message: string) => tell(to => to.problem(code, message));
  function letGo() {
    for (const piece of held) piece.fill(0);
    held = [];
    heldLength = 0;
  }
  function settle() {
    if (why || waiting || speaking || singing) return;
    if (hushed || !options.music?.due()) return sink?.state('listening');
    singing = true;
    void sing()
      .catch(error => logger.warn('music_failed', { error: errorCode(error) }))
      .finally(() => {
        singing = false;
        settle();
      });
  }
  function interrupt() {
    speaking?.abort();
    // From here on the microphone hears the person, also while the sound is still being wound up.
    audible = false;
    if (singing) hushed = true;
  }
  const talking = () => (begun || mode === 'manual') && performance.now() - lastSound < stalledMs;
  async function until(ready: () => boolean, signal = ended.signal) {
    while (!signal.aborted && !ready()) await delay(100, undefined, { signal }).catch(() => {});
  }
  // Nobody is talked over, and nothing is said to nobody. What was not begun yet waits a moment.
  const turnToSpeak = (signal?: AbortSignal) => until(() => !!sink && !talking(), signal);

  function sound(packet: Uint8Array) {
    if (why || !mode) return;
    const samples = read(packet);
    if (!samples) {
      if (++broken > 50) end('flood');
      return;
    }
    // Sound cannot arrive faster than it is spoken. Ten seconds cover what a bad line held back.
    soundMs += (samples.length / hearRate) * 1000;
    if (soundMs > performance.now() - started + 10_000) return end('flood');
    lastSound = performance.now();
    // Without echo cancellation the microphone mostly hears the reply.
    if (audible && mode !== 'realtime') return;
    if (mode === 'manual') {
      held.push(samples);
      heldLength += samples.length;
      if (heldLength > maxSpeechSamples) {
        letGo();
        mode = undefined;
        sink?.problem('too_long');
      }
      return;
    }
    detector ??= speechDetector();
    for (const event of detector.push(samples)) {
      lastSpeech = performance.now();
      begun = event.type === 'start';
      if (event.type === 'start') {
        if (audible) interrupt();
      } else if (event.type === 'long') sink?.problem('too_long');
      else if (event.type === 'speech') take(event.samples);
    }
    samples.fill(0);
  }
  // `goOn`: the other side is only ready to listen again, so what is being said goes on.
  function listen(next: Listening, goOn = false) {
    if (why) return;
    if (!goOn) interrupt();
    mode = next;
    lastSpeech = lastSound = performance.now();
    begun = false;
    letGo();
    detector?.reset();
    settle();
  }
  // The button was let go.
  function release() {
    if (mode !== 'manual') return;
    mode = undefined;
    lastSpeech = performance.now();
    const samples = new Float32Array(heldLength);
    let offset = 0;
    for (const piece of held) for (const sample of piece) samples[offset++] = sample / 32768;
    letGo();
    if (samples.length < hearRate / 4) return sink?.problem('no_speech');
    take(samples);
  }
  // One after another, so that answers come in the order of the questions.
  function take(samples: Float32Array<ArrayBuffer>) {
    if (waiting >= maxWaiting) {
      samples.fill(0);
      return sink?.problem('busy');
    }
    waiting++;
    const message = crypto.randomUUID();
    underway.add(message);
    const said = Math.round((samples.length / hearRate) * 1000);
    // Heard at once and not only after the answer before it, which may be the one that is to stop.
    const words = hearing.then(() => hear(engine, session, samples, ended.signal, options.agreed ?? undefined));
    hearing = words.then(
      ({ text }) => {
        if (leaving || !endsCall(text)) return;
        leaving = message;
        if (ordinary) interrupt();
      },
      () => {}
    );
    queue = queue
      .then(() => answer(message, words, said))
      .catch(error => {
        if (why) return;
        if (error instanceof Denied && error.status === 401) return end('login_ended');
        logger.warn('voice_turn_failed', { error: errorCode(error) });
        failed('no_reply', message);
      })
      .finally(() => {
        underway.delete(message);
        samples.fill(0);
        waiting--;
        hushed = false;
        lastSpeech = performance.now();
        if (closing && !waiting) void hangUp();
        else settle();
      });
  }
  const overtaken = (message: string) => !!leaving && leaving !== message;
  const linger = (heard: boolean) =>
    delay(heard ? farewellMs : readMs, undefined, { signal: ended.signal }).catch(() => {});
  // Half a sentence is heard to its end first. It may be a call for help.
  async function hangUp() {
    await until(() => !begun || !!waiting, AbortSignal.any([ended.signal, AbortSignal.timeout(lastWordsMs)]));
    if (closing && !waiting) end('hangup');
  }

  async function answer(message: string, words: Promise<Transcript>, said: number) {
    if (why) return;
    const times: Record<string, number> = { said };
    let since = performance.now();
    const lap = (name: string) => {
      const now = performance.now();
      times[name] = Math.round(now - since);
      since = now;
    };
    told = [];
    tell(to => to.state('thinking', message));
    let heard: Transcript;
    try {
      heard = await words;
    } catch (error) {
      if (why || (error instanceof Denied && error.status === 401)) throw error;
      return failed(
        error instanceof Denied && error.status === 429 ? 'transcription_limit' : 'transcription_failed',
        message
      );
    }
    if (why) return;
    lap('transcribe');
    const { text, mood } = heard;
    if (!/[\p{L}\p{N}]/u.test(text)) return failed('no_speech', message);
    if (text.length > 2000) return failed('text_too_long', message);
    tell(to => to.heard(message, text));
    // The sentence is stored and looked at before anything else is said. It may be a call for help (MOMO-US-623).
    const last = leaving === message;
    const handled = last ? undefined : await options.command?.(text);
    const turn = handled ? undefined : await submit(message, text, mood);
    // The answer does not depend on it. Whoever is leaving is not kept with it, so it stays due.
    const opening = last ? undefined : await options.opening?.(text).catch(() => undefined);
    if (handled) {
      if (await open(message, opening)) await say(message, handled);
      return;
    }
    if (typeof turn !== 'object') {
      failed(turn ?? 'not_sent', message);
      // Whoever has no screen sees no alert, and what was said may have been a call for help.
      const notice = turn && (await options.unagreed?.(text).catch(() => undefined));
      if (notice) {
        const how = await say(message, notice);
        if (last) await linger(how === 'done');
      }
      closing ||= last;
      return;
    }
    const reply = await settled(message, turn.id, turn.conversation);
    if (why) return;
    lap('reply');
    // Nobody waits for an answer to what was said before “不聊了”. Help is shown all the same.
    if (overtaken(message) && (!reply || reply.kind === 'normal')) return;
    if (!reply) {
      failed('no_reply', message);
      closing ||= last;
      return;
    }
    tell(to => to.replied(message, reply));
    // Whoever lost the connection for a moment still hears the answer.
    await until(() => !!sink);
    // Nobody who was just given a number to call wants the song back by itself.
    if (isHelp(reply)) options.music?.leave();
    // Help comes first. What else was due stays due.
    if (reply.kind === 'normal' && !(await open(message, opening))) return;
    let spoken = false;
    await speak(message, reply, !!engine.skills?.brief(turn.id), () => {
      spoken = true;
      lap('voice');
    });
    // Durations only. Who spoke and what was said stay out of it.
    logger.info('voice_turn', times);
    if (reply.kind === 'crisis' || reply.kind === 'other') {
      // The goodbye, or what came after it, was a call for help. Nobody is cut off then.
      if (last || closing) [leaving, closing] = [undefined, false];
    } else if (last) {
      await linger(spoken);
      closing = true;
    }
  }

  async function place(): Promise<{ id: string; limits?: Limits }> {
    return authorized(db, session, async tx => {
      const limits = await options.limits?.(tx);
      if (options.conversation) return { id: (await conversation(tx, options.conversation)).id, limits };
      // A conversation in which other rules held would carry its content over, so those are left alone (MOMO-US-624).
      const [open] = (
        await tx.execute<{ id: string }>(sql`select c.id from conversations c
          where c.user_id=${session.user} and c.login_id=${session.id} and c.revoked_at is null
            and coalesce((select max(t.received_at) from turns t where t.conversation_id=c.id),c.created_at)
              >clock_timestamp()-${newConversationMs}*interval '1 millisecond'
            and not exists(select 1 from turns t where t.conversation_id=c.id and t.recall<>${limits?.recall ?? true})
          order by c.created_at desc limit 1`)
      ).rows;
      if (open) return { id: open.id, limits };
      const id = crypto.randomUUID();
      await startConversation(tx, session, id);
      return { id, limits };
    });
  }
  async function submit(message: string, text: string, mood?: VoiceMood) {
    for (const last of [false, true]) {
      try {
        const { id, limits } = await place();
        if (why) return;
        const turn = await submitTurn(engine, session, id, message, text, {
          limits,
          player: options.music?.player,
          mood
        });
        run(session.user, turn.urgent);
        return { id: turn.id, conversation: id };
      } catch (error) {
        if (error instanceof Denied && error.status === 401) throw error;
        // The same words would be refused again until they agreed on a page or a phone.
        if (error instanceof Refused && error.reason === 'notice_needed') return error.reason;
        // The conversation was deleted meanwhile, and the next try starts another one. Or the database failed: the same
        // number is stored once, however often it is sent.
        if (last || (error instanceof Denied && (error.status !== 404 || options.conversation))) return;
      }
    }
  }
  async function settled(message: string, id: string, conversationId: string): Promise<Replied | undefined> {
    const key = `${session.user}/${conversationId}`;
    let change = Promise.withResolvers<typeof wake>();
    const signal = () => change.resolve(wake);
    const group = engine.commitListeners.get(key) ?? new Set<() => void>();
    group.add(signal);
    engine.commitListeners.set(key, group);
    const until = performance.now() + replyMs;
    try {
      while (!why && performance.now() < until) {
        change = Promise.withResolvers();
        try {
          const [turn] = await authorized(
            db,
            session,
            async tx =>
              (
                await tx.execute<{
                  state: string;
                  reply: string;
                  kind: Kind;
                  reply_id: string;
                  reply_tone: string | null;
                }>(sql`select state,reply,kind,reply_id,reply_tone from turns where id=${id} and removed_at is null`)
              ).rows,
            'share'
          );
          if (turn?.state === 'committed')
            return { id: turn.reply_id, text: turn.reply, kind: turn.kind, tone: turn.reply_tone };
          if (!turn || (turn.state !== 'queued' && turn.state !== 'processing')) return;
          if (overtaken(message) && turn.kind === 'normal')
            return void (await authorized(db, session, tx => cancelTurns(tx, session.user, conversationId, message)));
        } catch (error) {
          // A database that does not answer for a moment says nothing about the reply, which may be a call for help.
          if (error instanceof Denied) throw error;
        }
        await Promise.race([change.promise, delay(500, undefined, { signal: ended.signal }).catch(() => {})]);
      }
    } finally {
      if (group.delete(signal) && !group.size) engine.commitListeners.delete(key);
    }
  }

  // Music follows at once. A device takes a pause for the end of the answer and would hang up or listen.
  const follows = () => !why && waiting < 2 && !!options.music?.due();
  // Shown, and not read out.
  async function show(message: string, { text, tone }: Replied) {
    await turnToSpeak();
    sink?.speaking(message, text, tone);
    sink?.quiet(message, 'off', follows());
  }
  // Help that may have gone to a connection that was already dead is not over, and nothing takes its place on the screen,
  // until there is a sign of life, or another connection.
  async function arrived() {
    const at = performance.now();
    const before = connection;
    const heardFrom = () => sink?.silentMs === undefined || performance.now() - sink.silentMs > at;
    await until(() => connection !== before || heardFrom());
  }
  async function speak(message: string, reply: Replied, brief: boolean, heardFirst: () => void) {
    // The song is the answer, or the silence is.
    if (brief && reply.kind === 'normal' && options.music) return show(message, reply);
    if (reply.kind !== 'normal' || !reply.tone) {
      const notice = await options.notice?.(reply);
      // From the beginning again, when the connection was lost in the middle of it.
      for (let before: number | undefined; !why && before !== connection;) {
        before = connection;
        if (notice) await say(message, notice);
        else {
          await turnToSpeak();
          sink?.quiet(message, 'off', false);
        }
        if (isHelp(reply)) await arrived();
      }
      return;
    }
    let id: string;
    try {
      ({ id } = await ticket(engine, session, reply.id));
    } catch (error) {
      if (error instanceof Denied && error.status === 401) throw error;
      const off = error instanceof Denied;
      if (follows()) await show(message, reply);
      else {
        await turnToSpeak();
        sink?.quiet(message, off ? 'off' : 'failed', false);
      }
      return sink?.problem(off ? 'speech_off' : 'speech_failed', message);
    }
    await play(message, reply.text, reply.tone, signal => voiced(spoken(id, signal)), {
      heardFirst,
      allowed: () => mayGoOn(engine, session, id),
      follows
    });
  }
  async function* voiced(source: AsyncIterable<Uint8Array>) {
    for await (const frame of frames(source)) yield write(frame);
  }
  // One song, from where it stopped. It is sent like a reply, no faster than it is heard.
  async function sing() {
    const song = await options.music?.song();
    if (!song) return;
    let sent = 0;
    const free = () => !waiting && !hushed;
    // A number of its own: it answers no message.
    const how = await play(crypto.randomUUID(), `《${song.title}》`, null, () => each(song.packets), {
      begin: free,
      follows: song.followed,
      count: () => sent++
    });
    lastSpeech = performance.now();
    // What is still in the other side's buffer was not heard.
    song.heard(Math.max(0, sent - leadFrames), how === 'done' || how === 'failed');
  }
  async function* spoken(id: string, signal: AbortSignal) {
    const response = await streamAudio(engine, session, id, signal);
    yield* response.body as unknown as AsyncIterable<Uint8Array>;
  }
  // Before the answer. Whoever stops it does not want to hear the answer either: false.
  async function open(message: string, opening?: Opening) {
    if (!opening) return true;
    const how = await say(message, opening, true);
    if (how === 'done' || how === 'off') await opening.told();
    if (how === 'off') await linger(false);
    return !why && how !== 'interrupted';
  }
  async function say(message: string, { text, audio }: Notice, more = false): Promise<Quiet | undefined> {
    if (audio) return play(message, text, null, () => voiced(wholeFile(audio)), { more });
    await turnToSpeak();
    if (why || (more && overtaken(message))) return;
    // Shown for as long as nothing else is said.
    sink?.speaking(message, text, null);
    sink?.quiet(message, 'off', more);
    return 'off';
  }
  async function play(
    message: string,
    text: string,
    tone: string | null,
    // Opus packets of one frame each.
    source: (signal: AbortSignal) => AsyncIterable<Uint8Array>,
    {
      more = false,
      heardFirst,
      allowed,
      follows,
      begin,
      count
    }: {
      more?: boolean;
      heardFirst?(): void;
      allowed?(): Promise<unknown>;
      // Something else comes right after it, as `more` says, but only known at its end.
      follows?(): boolean;
      // Asked once nobody is talking any more: whether it is still wanted.
      begin?(): boolean;
      count?(): void;
    } = {}
  ): Promise<Quiet | undefined> {
    // Nothing is fetched, or paid for, that nobody may hear in the end.
    await turnToSpeak();
    if (why || begin?.() === false) return;
    const plain = more || !!allowed;
    if (plain && overtaken(message)) return;
    const stop = new AbortController();
    speaking = stop;
    ordinary = plain;
    const until = AbortSignal.any([stop.signal, ended.signal]);
    // Withdrawing the agreement or deleting the reply also stops what was already fetched.
    const watch = allowed && watchClaim(allowed, until, 1000);
    const signal = watch ? AbortSignal.any([until, watch.revoked]) : until;
    const done = (how: Quiet) => {
      sink?.quiet(message, how, (more || !!follows?.()) && how !== 'interrupted');
      return how;
    };
    let start = 0;
    let sent = 0;
    try {
      for await (const packet of ahead(source(signal))) {
        signal.throwIfAborted();
        if (!sent) {
          // They may have gone on talking while the sound was fetched.
          await turnToSpeak(signal);
          signal.throwIfAborted();
          if (begin?.() === false) return;
          audible = true;
          start = performance.now();
          heardFirst?.();
          sink?.speaking(message, text, tone);
          // A song answers no message, so nobody can ask what became of it.
          sink?.state('speaking', begin ? undefined : message);
        }
        const early = start + (sent - leadFrames) * frameMs - performance.now();
        if (early > 0) await delay(early, undefined, { signal });
        sink?.sound(packet);
        sent++;
        count?.();
      }
      const rest = start + sent * frameMs - performance.now();
      if (rest > 0) await delay(rest, undefined, { signal });
      signal.throwIfAborted();
      return done(sent ? 'done' : 'failed');
    } catch (error) {
      if (why) return;
      if (signal.aborted) return done('interrupted');
      if (error instanceof Denied && error.status === 401) throw error;
      done('failed');
      sink?.problem(error instanceof Denied && error.status === 409 ? 'speech_limit' : 'speech_failed', message);
      return 'failed';
    } finally {
      watch?.stop();
      if (speaking === stop) {
        speaking = undefined;
        audible = false;
      }
    }
  }

  return {
    sound,
    listen,
    release,
    interrupt,
    end,
    ended: gone.promise,
    get why() {
      return why;
    },
    // Another connection takes over the same call, or there is none for a moment. Half a sentence and the rest of an
    // answer are lost on purpose, but not an answer that was not begun, and never help. A held button does not count as
    // held any more.
    attach(next: CallSink | undefined) {
      if (why) return;
      connection++;
      sink = undefined;
      cut ||= begun || mode === 'manual';
      begun = false;
      interrupt();
      detector?.reset();
      letGo();
      if (mode === 'manual') mode = undefined;
      // Nobody asked for silence. The song goes on once somebody is there again.
      hushed = false;
      if (!next) return;
      sink = next;
      lastSpeech = performance.now();
      for (const what of told) what(next);
      if (cut) next.problem('no_speech');
      cut = false;
      // Last, so that it says how things really stand.
      next.state(waiting ? 'thinking' : 'listening');
      if (options.music?.due()) settle();
    }
  };
}

// Every call of this process. An account has one at a time: whoever calls last is connected.
export function callDesk(engine: Engine, run: (user: string, urgent?: boolean) => void, capacity = 100) {
  const calls = new Map<string, Call>();
  const underway = new Set<string>();
  return {
    // Whether a call, also one that just ended, may still store this message or its answer.
    working: (message: string) => underway.has(message),
    // `place` is what the caller's region has (MOMO-US-414).
    open(session: Session, options: CallOptions, sink: CallSink, place = engine): Call {
      const hearer = hearsWith(place);
      if (!hearer || !sharesNotices(place, engine)) throw new CallRefused('recording_unavailable');
      if (options.agreed !== hearer) throw new CallRefused('recording_consent');
      const previous = calls.get(session.user);
      if (!previous && calls.size >= capacity) throw new CallRefused('busy');
      previous?.end('elsewhere');
      const call = startCall(engine, session, options, sink, run, underway);
      calls.set(session.user, call);
      void call.ended.then(() => {
        if (calls.get(session.user) === call) calls.delete(session.user);
      });
      return call;
    },
    get size() {
      return calls.size;
    },
    stop() {
      for (const call of [...calls.values()]) call.end('shutdown');
    }
  };
}
export type CallDesk = ReturnType<typeof callDesk>;
