import { continuesTopic, listenRequest, localReply, preferenceQuestions } from '@meetmomo/momo-core';
import { humanMemory, type AuthorizedProfile } from './letta-memory.js';

export type Access = {
  // The synthetic authority increments this on edits, withdrawal and reauthorization.
  revision: number;
  persona: string;
  profile?: AuthorizedProfile;
};

export type Committed = {
  no: number;
  model: string;
  input: string;
  reply: string;
  topic?: { detail: string; source: number };
  listening?: { cue: string; since: number };
  start: number;
};

export type Context = {
  persona: string;
  profile?: string;
  unfinished?: Committed['topic'];
  mode: ReturnType<typeof localReply>['mode'];
  recent: { input: string; reply: string }[];
  input: string;
};

// Only extract a bounded, explicitly unfinished detail from a synthetic user's
// statement. Never summarize an assistant draft or promote a topic to a profile.
function unfinished(input: string) {
  const match = input
    .trim()
    .match(
      /^(?:我还没(?:讲|说)完的是|还没聊完的是|上次说到|i (?:haven't finished talking|was telling you) about )([\p{L}\p{N} ·-]{1,48})(?=[，。！,!.]|$)/iu
    );
  const detail = match?.[1]?.trim();
  if (detail && !listenRequest.test(detail)) return detail;
}

export function nextContext(
  access: Access,
  recent: Committed[],
  no: number,
  model: string,
  input: string,
  now: number
) {
  const last = recent.at(-1);
  const detail = unfinished(input);
  const recallName = /我叫(?:什么|啥)|我的(?:名字|姓名)|我是谁|\bmy name\b/i.test(input);
  const recallHobby =
    /我的(?:爱好|兴趣)|\bmy (?:hobby|hobbies|interests?)\b/i.test(input) || !!preferenceQuestions(input).broad;
  const follow = last && !detail && !recallName && !recallHobby && continuesTopic(input);
  const recap = /^(?:刚才|之前|上次)(?:我们)?(?:聊|说)到哪(?:里|儿)?了?[？?。]?$/.test(input.trim());
  const topic = detail ? { detail, source: no } : follow || recap ? last?.topic : undefined;
  const previous = follow ? last.listening : undefined;
  // Keep the timestamp of the original request even after it leaves the eight-turn window.
  const { mode } = localReply(input, 'warm', previous ? [{ input: previous.cue, ageMs: now - previous.since }] : []);
  const cue = listenRequest.exec(input)?.[0];
  const listening = cue ? { cue, since: now } : mode === 'listen' ? previous : undefined;
  // Neither verbatim history nor an expired request crosses a segment boundary.
  const start = follow && last.model === model && (!previous || listening) ? last.start : no;
  const context: Context = {
    persona: access.persona,
    profile:
      (recallName || recallHobby) && access.profile
        ? humanMemory(access.profile, recallHobby ? 'profile-recall' : 'conversation')
        : undefined,
    unfinished: follow || recap ? topic : undefined,
    mode,
    recent: recent.filter(t => t.no >= start && t.model === model).map(({ input, reply }) => ({ input, reply })),
    input
  };
  return { context, next: { no, model, input, topic, listening, start } };
}
