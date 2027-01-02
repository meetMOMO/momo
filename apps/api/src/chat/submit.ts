import { replyLanguage } from '@meetmomo/momo-core';
import { agreedNotice, sql } from '@meetmomo/momo-database';
import { signupNoticeVersion, type VoiceMood } from '@meetmomo/momo-contract';
import { keepMood, requireAdmission, screenInput, type Engine } from './engine.js';
import { engineOf } from './places.js';
import { chosenReader, readsOnce, speechOn } from './speech.js';
import { authorized, conversation, Denied, haltedBy, Refused, register, type Limits, type Session } from './store.js';

// One way in for a message, typed on a page or a phone or said to a device: consent, calendar, input check, then
// registration under the id the sender chose. The same id again never makes a second message.
export async function submitTurn(
  base: Engine,
  s: Session,
  id: string,
  clientId: string,
  input: string,
  // `player`: who makes the sound when this asks for music (MOMO-US-702). `mood`: how it sounded, if it was spoken.
  // `opening`: the question of Momo's it answers (MOMO-US-308).
  options: {
    externalModel?: string;
    unknownModel?: boolean;
    limits?: Limits;
    player?: string;
    mood?: VoiceMood;
    opening?: string;
  } = {}
): Promise<{ id: string; state: string; urgent: boolean }> {
  const engine = await engineOf(base, s.user);
  const db = engine.db;
  // Omitted model always means the existing local or synthetic path, even after a default change.
  const external = options.externalModel ? engine.openai?.external : undefined;
  if (options.unknownModel || options.externalModel !== external?.model) throw new Denied(409);
  // Capture the speaker's calendar before screening. A retry keeps the original message and calendar.
  const messageAt = engine.clock();
  const { registered, zone, speechVersion } = await authorized(db, s, async (tx, a) => {
    await conversation(tx, id);
    // Nothing new is written down for people who have not been told who may read it (MOMO-US-503).
    if (engine.hosted && (await agreedNotice(tx, s.user)) !== signupNoticeVersion) throw new Refused('notice_needed');
    const registered = (
      await tx.execute(sql`select 1 from turns where conversation_id=${id} and client_message_id=${clientId}`)
    ).rowCount;
    return {
      registered,
      zone: a.memory ? a.timezone : null,
      speechVersion:
        readsOnce(engine) && speechOn(engine, a, await chosenReader(engine, tx, a.user_id))
          ? a.speech_version
          : undefined
    };
  });
  requireAdmission(engine, s.user);
  const receiver = external && engine.openai ? engine.openai : engine.provider;
  const target = receiver.external?.target;
  // The page can choose the developer's endpoint, and a resend has to repeat that choice. The configured model may have
  // changed since the message was accepted, which is no reason to refuse it.
  const accepts = (stored: string | null) =>
    stored === (target ?? null) || (!external && stored !== engine.openai?.external?.target);
  const screenStarted = performance.now();
  // Without a model of its own for the checks, the receiver chosen for this turn also checks it, so a local outage
  // does not block the external path.
  const screening = registered
    ? undefined
    : await screenInput(engine, s, engine.safety ?? receiver, id, clientId, input);
  const screenMs = screening ? performance.now() - screenStarted : undefined;
  return authorized(db, s, async (tx, a) => {
    requireAdmission(engine, s.user);
    const turn = await register(
      tx,
      // A crisis case records the region whose help was shown.
      engine.support ? { ...a, region: engine.support.region } : a,
      id,
      clientId,
      input,
      screening,
      engine.clock(),
      // Where this conversation goes. A later change of the reply model never gets to read it.
      target,
      screenMs,
      { messageAt, zone },
      speechVersion,
      accepts,
      options.limits,
      engine.hosted,
      options.opening
    );
    // Before this is stored for good, so that nobody can start on the reply without it.
    if (options.mood && !registered && turn.state === 'queued') keepMood(engine, turn.id, options.mood);
    // Whoever needs help, or gets no replies now, gets no music either. The same message again does nothing new.
    // `closed`: nobody writes replies for this region (MOMO-US-414).
    const silent = engine.closed || registered || turn.state !== 'queued';
    if (engine.skills && !silent && !(await haltedBy(tx, a))) {
      const ordinary = await tx.execute(sql`select 1 from turns where id=${turn.id} and kind='normal'`);
      const place = { user: s.user, player: options.player };
      if (ordinary.rowCount) await engine.skills.take(turn.id, input, place, replyLanguage(input));
    }
    return turn;
  });
}
