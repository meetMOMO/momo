import { asUser, finishSpeech, reserveSpeech } from '@meetmomo/momo-database';
import type { VoiceGroup, Voices } from '@meetmomo/momo-contract';
import type { ServiceVoice } from '@meetmomo/momo-llm';
import { authorized, Denied, type Session } from './store.js';
import type { Engine } from './engine.js';
import { engineOf } from './places.js';
import { chosenReader, inService, nameIn, reader } from './speech.js';
import { keepSample, readSample, sampleFile } from './voice-files.js';

// Picking a voice (MOMO-US-411): what the services offer, and one fixed sentence to hear each of them.
const sentence = (language: string) =>
  language === 'zh' || language === 'yue'
    ? '你好，我是 Momo。今天过得怎么样？'
    : 'Hi, I am Momo. How was your day today?';
// In memory. A sample is about 150 KB, and the ones heard longest ago make room.
const kept = 100;

export function voiceRoom(engine: Engine) {
  const samples = new Map<string, Promise<Uint8Array<ArrayBuffer>>>();
  // In here `place` is what the caller's region has (MOMO-US-414). A sample holds nothing of anybody, so all share them.
  const groups = (place: Engine): Promise<VoiceGroup[]> =>
    Promise.all(
      (place.externalSpeech ?? []).map(async ({ service, target, voices }) => {
        const found = await voices().catch(() => undefined);
        return {
          service,
          receiver: target,
          voices: (found ?? []).map(({ id, ...voice }) => ({ id: inService(service, id), ...voice })),
          ...(found ? {} : { unavailable: true as const })
        };
      })
    );
  // Asks only the service the voice belongs to, so that one that is down does not hold up the others.
  async function find(place: Engine, id: string) {
    const service = place.externalSpeech?.find(({ service }) => id.startsWith(`${service}/`));
    const found = await service?.voices().catch(() => undefined);
    return found?.find(voice => inService(service!.service, voice.id) === id);
  }

  // From the disk when it was made before, whoever asked for it and on whichever server. Otherwise made now and kept.
  async function open(place: Engine, session: Session, id: string, voice: ServiceVoice) {
    const file = engine.sampleFolder && sampleFile(engine.sampleFolder, reader(place, id).config, voice.name, voice.id);
    const before = file && (await readSample(file));
    if (before) return before;
    const audio = await make(place, session, id, sentence(voice.language));
    if (file) await keepSample(file, audio);
    return audio;
  }
  // Costs a few characters. Nothing the user said is in it, so the ledger does not count it as content sent to the
  // service. Listening around never takes more than half of a day's characters from the replies.
  async function make(place: Engine, session: Session, id: string, text: string) {
    const { voice, config, outside } = reader(place, id);
    if (voice !== id || !outside) throw new Denied(404);
    const claimed = await asUser(engine.db, session.user, tx =>
      reserveSpeech(
        tx,
        session.user,
        outside.service,
        `sample/${voice}`,
        `sample/${config}`,
        outside.estimate(text),
        Math.floor(outside.dailyCharacters / 2),
        engine.budget.timezone,
        engine.clock()
      )
    );
    if (claimed === 'exhausted') throw new Denied(409);
    // It goes on when the listener has left: it is paid for, and the next one hears it at once.
    const signal = AbortSignal.timeout(place.speechTimeoutMs ?? place.timeoutMs);
    const { outcome, characters, audio } = await outside.synthesize(text, 'warm', nameIn(voice), signal);
    await finishSpeech(engine.db, claimed, outcome, characters);
    if (!audio) throw new Denied(503);
    return audio;
  }

  return {
    async list(session: Session): Promise<Voices> {
      const place = await engineOf(engine, session.user);
      const { voice, outside } = await authorized(
        engine.db,
        session,
        tx => chosenReader(place, tx, session.user),
        'share'
      );
      if (!place.channels.speech || !outside) throw new Denied(404);
      return { selected: voice as Voices['selected'], groups: await groups(place) };
    },
    // Whether a voice can be saved. Serena and Vivian always can.
    offers: async (place: Engine, id?: string) => !id?.includes('/') || !!(await find(place, id)),
    async sample(session: Session, id: string) {
      await authorized(engine.db, session, async () => {}, 'share');
      const place = await engineOf(engine, session.user);
      if (!place.channels.speech) throw new Denied(404);
      const voice = await find(place, id);
      if (!voice) throw new Denied(404);
      const key = `${reader(place, id).config}/${id}`;
      const made = samples.get(key) ?? open(place, session, id, voice);
      samples.delete(key);
      samples.set(key, made);
      if (samples.size > kept) samples.delete(samples.keys().next().value!);
      made.catch(() => samples.get(key) === made && samples.delete(key));
      return made;
    }
  };
}
