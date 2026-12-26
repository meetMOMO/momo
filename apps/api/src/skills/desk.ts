import type { ReplyLanguage } from '@meetmomo/momo-core';

// What Momo can do besides talking (MOMO-US-701). A sentence that was stored and checked like any other is offered to
// each skill once, before a reply is written. The skill that knows it acts and leaves the words to say, so a reply about
// something done is never made up by the model. A new ability is one more entry here and no change to a page or device.
export type Place = {
  user: string;
  // Who makes the sound: one page, or one device or phone in a call. Without it this place cannot play anything.
  player?: string;
};
// `brief`: what was done speaks for itself, so a device does not say it as well.
export type Done = { text: string; brief: boolean };
export type Skill = {
  id: string;
  // Undefined when the sentence is not for this skill.
  take(text: string, place: Place, language: ReplyLanguage): Promise<Done | undefined>;
  // Whether it could be an order at all. Orders are no examples for the model: it would learn to say “好，放了” itself.
  about(text: string, user: string): Promise<boolean>;
};

// How many answers wait at most to be written into their reply.
const kept = 2000;
export function skillDesk(skills: Skill[]) {
  const done = new Map<string, Done>();
  async function first(text: string, place: Place, language: ReplyLanguage) {
    for (const skill of skills) {
      const answer = await skill.take(text, place, language);
      if (answer) return answer;
    }
  }
  return {
    // Once per message, when it is stored. A reply can be prepared again after that, and nothing may happen twice.
    async take(turn: string, text: string, place: Place, language: ReplyLanguage) {
      const answer = await first(text, place, language);
      if (!answer) return;
      done.set(turn, answer);
      if (done.size > kept) done.delete(done.keys().next().value!);
    },
    // What to answer. After a restart nobody knows what was done, and an app that never said where it can play has no
    // place for it. Both are told that nothing plays here.
    answer: async (turn: string, text: string, user: string, language: ReplyLanguage) =>
      done.get(turn)?.text ?? (await first(text, { user }, language))?.text,
    brief: (turn: string) => !!done.get(turn)?.brief,
    async about(text: string, user: string) {
      for (const skill of skills) if (await skill.about(text, user)) return true;
      return false;
    }
  };
}
export type SkillDesk = ReturnType<typeof skillDesk>;
