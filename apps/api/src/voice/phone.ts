import type { Context } from 'hono';
import { upgradeWebSocket } from '@hono/node-server';
import { appHeader } from '@meetmomo/momo-contract/api';
import {
  resumeMs as defaultResumeMs,
  voiceEnds,
  voiceProblems,
  voiceSend,
  type VoiceEnd,
  type VoiceProblem,
  type VoiceReceive,
  type VoiceSend
} from '@meetmomo/momo-contract/voice';
import { replyLanguage } from '@meetmomo/momo-core';
import { sql } from '@meetmomo/momo-database';
import { errorCode, logger } from '@meetmomo/momo-probe/log';
import { requireAdmission, type Engine } from '../chat/engine.js';
import { engineOf } from '../chat/places.js';
import { bearer, phoneSession } from '../chat/logins.js';
import { authorized, conversation, Denied, renewSession, type Session } from '../chat/store.js';
import { outdated, type Minimum } from '../chat/v1.js';
import { CallRefused, type Call, type CallDesk, type CallEnd, type CallProblem, type CallSink } from './call.js';
import type { NoticeShelf } from './notices.js';
import { frameMs, speakRate } from './opus.js';
import type { RestTimer } from './rest.js';
import { connect, connectionLimiter, type Line, type Peer } from './socket.js';

// The voice format of a phone (MOMO-US-605), published with the rest of /api/v1. This file only translates, and keeps a
// call for a few seconds when the connection is lost. What happens in a call is decided in call.ts, the same as for a
// device.
class Refused extends Error {
  constructor(readonly code: VoiceEnd) {
    super(code);
  }
}
const problems: Partial<Record<CallProblem, VoiceProblem>> = { busy: 'too_fast' };
const ends: Partial<Record<CallEnd, VoiceEnd>> = { login_ended: 'signed_out', dropped: 'call_ended' };
// Says which code a failure is. An upgrade that is refused only shows the app a broken connection, so everything is
// answered after connecting.
function reason(error: unknown): VoiceEnd {
  if (error instanceof Refused || error instanceof CallRefused) return error.code;
  if (error instanceof Denied && error.status === 401) return 'signed_out';
  if (error instanceof Denied && error.status === 404) return 'not_found';
  logger.warn('phone_voice_failed', { error: errorCode(error) });
  return 'busy';
}

type Kept = { id: string; call: Call; login: string; line: Line; timer?: NodeJS.Timeout };
export function phoneVoice(
  engine: Engine,
  { key, idleMs, minimum }: { key: string; idleMs: number; minimum: Minimum },
  { desk, shelf, rest }: { desk: CallDesk; shelf: NoticeShelf; rest: RestTimer },
  resumeMs = defaultResumeMs
) {
  const mayConnect = connectionLimiter();
  const calls = new Map<string, Kept>();

  async function admit(c: Context): Promise<Session> {
    const problem = await outdated(c.req.header(appHeader), minimum);
    if (problem) throw new Refused(problem);
    // A page's cookie and a device's token open nothing here.
    const session = await phoneSession(key, bearer(c.req.header('Authorization') ?? ''));
    requireAdmission(engine, session.user);
    if (!mayConnect(session.id)) throw new Refused('too_many');
    await authorized(engine.db, session, async () => {}, 'share');
    await renewSession(engine.db, session, idleMs);
    return session;
  }

  return upgradeWebSocket(async c => {
    const admitted = await admit(c).catch(reason);
    return connect(
      (line, greeted) => {
        if (typeof admitted !== 'string') return phoneLine(admitted, line, greeted);
        finish(line, admitted);
        return { message() {}, sound() {}, closed() {} };
      },
      5000,
      { type: 'alive' } satisfies VoiceReceive
    );
  });

  function finish(line: Line, code: VoiceEnd) {
    line.send({ type: 'end', error: code, retry: voiceEnds[code].retry } satisfies VoiceReceive);
    line.close(1000, code);
  }
  function phoneLine(session: Session, line: Line, greeted: () => void): Peer {
    const send = (message: VoiceReceive) => line.send(message);
    let mine: Kept | undefined;
    let started = false;
    const sink: CallSink = {
      state: (state, message) => send({ type: 'state', state, ...(message && { message }) }),
      heard: (message, text) => send({ type: 'heard', message, text }),
      replied: (message, { id, text, kind }) => send({ type: 'reply', message, reply_id: id, text, kind }),
      speaking: (message, text) => send({ type: 'speaking', message, text }),
      sound: frame => line.sound(frame),
      quiet: (message, why) => send({ type: 'quiet', message, why }),
      problem(code, message) {
        const error = problems[code] ?? (code as VoiceProblem);
        send({ type: 'problem', error, retry: voiceProblems[error].retry, ...(message && { message }) });
      },
      end: why => finish(line, ends[why] ?? (why as VoiceEnd)),
      get silentMs() {
        return line.silentMs;
      }
    };
    const ready = (id: string, resumed: boolean) =>
      send({ type: 'ready', call: id, resumed, resumeMs, speakRate, frameMs });

    async function start({ receiver, conversation: chosen, resume }: Extract<VoiceSend, { type: 'start' }>) {
      greeted();
      if (resume !== undefined) return again(resume);
      if (chosen) await authorized(engine.db, session, tx => conversation(tx, chosen), 'share');
      const id = crypto.randomUUID();
      const place = await engineOf(engine, session.user);
      const call = desk.open(
        session,
        {
          agreed: receiver ?? 'momo',
          conversation: chosen,
          opening: text => rest(session, text),
          notice: reply => shelf.forReply(reply),
          unagreed: text => shelf.say('agree', replyLanguage(text)),
          music: engine.music?.inCall(session.user, session.id)
        },
        sink,
        place
      );
      mine = { id, call, login: session.id, line };
      calls.set(id, mine);
      void call.ended.then(() => {
        clearTimeout(calls.get(id)?.timer);
        calls.delete(id);
      });
      // The phone hung up while this was looked up.
      if (line.gone) return call.end('hangup');
      ready(id, false);
    }
    // The old connection may still look alive here, for example after a change from Wi-Fi to mobile data.
    function again(id: string) {
      const kept = calls.get(id);
      if (!kept || kept.login !== session.id || kept.call.why || kept.line.silentMs > resumeMs)
        throw new Refused('call_ended');
      clearTimeout(kept.timer);
      const { line: old } = kept;
      mine = kept;
      kept.line = line;
      old.close(1000, 'resumed');
      ready(id, true);
      kept.call.attach(sink);
    }
    async function check(message: string) {
      // Asked first: once nobody works on it any more, what is stored is final.
      const working = desk.working(message);
      const [turn] = await authorized(
        engine.db,
        session,
        async tx =>
          (
            await tx.execute<{ conversation_id: string }>(
              sql`select conversation_id from turns where user_id=${session.user} and client_message_id=${message}`
            )
          ).rows,
        'share'
      );
      send({
        type: 'checked',
        message,
        state: turn ? 'stored' : working ? 'working' : 'missing',
        ...(turn && { conversation: turn.conversation_id })
      });
    }
    const failed = (error: unknown) => finish(line, reason(error));
    // Another connection took this call over. What the network held back on this one comes too late.
    const over = () => !!mine && mine.line !== line;
    return {
      message(value) {
        if (over()) return;
        const parsed = voiceSend.safeParse(value);
        if (!parsed.success) {
          // A newer app may say more than this server knows.
          if (!started || known.has(value.type)) finish(line, 'invalid_request');
          return;
        }
        const message = parsed.data;
        if (message.type === 'start') {
          if (started) return finish(line, 'invalid_request');
          started = true;
          return void start(message).catch(failed);
        }
        if (message.type === 'end' && !mine) return finish(line, 'hangup');
        if (!mine) return finish(line, 'invalid_request');
        if (message.type === 'check') return void check(message.message).catch(failed);
        const { call } = mine;
        if (message.type === 'listen') call.listen(message.mode);
        else if (message.type === 'release') call.release();
        else if (message.type === 'interrupt') call.interrupt();
        else call.end('hangup');
      },
      sound: packet => void (over() || mine?.call.sound(packet)),
      closed() {
        if (!mine || over() || mine.call.why) return;
        const { call } = mine;
        call.attach(undefined);
        mine.timer = setTimeout(() => call.end('dropped'), Math.max(0, resumeMs - line.silentMs));
      }
    };
  }
}
const known = new Set<unknown>(voiceSend.options.map(option => option.shape.type.value));
