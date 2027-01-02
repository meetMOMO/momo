import { sql } from 'drizzle-orm';
import {
  localDate,
  mayRecallEvent,
  noteInList,
  noteLine,
  recallListLimit,
  relationCues,
  relationEn,
  relationZh,
  simplified,
  saidOff,
  withheld,
  type RecallEntry,
  type ReplyLanguage,
  type SavedFact
} from '@meetmomo/momo-core';
import type { Transaction } from './index.js';
import { confirmedHabit, markOff, maybePlan, planLabel, severalPlans } from './candidates.js';
import { savedFacts, type Source } from './memory.js';
import { notesInUse } from './notes.js';
import { confirmedPeople, confirmedTraits, type ConfirmedPerson } from './understanding.js';

// MOMO-US-118: what a self-hosted model may choose from, and what a reply gets of the things it chose. Both read the
// same rows under the same conditions, so a thing that was forgotten, withdrawn, ended or is over in between is gone.
type Account = { memory: boolean; events: boolean; timezone: string | null };
type Plan = { id: string; title: string; date: string; source_no: number; off?: boolean };
async function comingPlans(tx: Transaction, a: Account, at: Date): Promise<Plan[]> {
  if (!a.events || !a.timezone) return [];
  const { rows } = await tx.execute<Plan>(sql`select id,proposal->>'title' as title,proposal->>'date' as date,source_no
    from memory_items where kind='event' and state='confirmed' and proposal->>'date'>=${localDate(at, a.timezone)}
      order by proposal->>'date',source_no,id`);
  return markOff(tx, rows);
}
const currentPeople = async (tx: Transaction) => (await confirmedPeople(tx)).filter(person => !person.ended);
const named = ({ name, aliases }: ConfirmedPerson) => name ?? aliases[0] ?? '';

// The nearest plans, everybody, then the latest notes. A plan somebody else has, or a message too private to look
// anybody up for, leaves that kind off the list, as it does for the rules.
export async function recallEntries(
  tx: Transaction,
  a: Account,
  input: string,
  at: Date,
  language: ReplyLanguage
): Promise<RecallEntry[]> {
  if (!a.memory) return [];
  const plans = mayRecallEvent(input) ? await comingPlans(tx, a, at) : [];
  const people = withheld(input) ? [] : await currentPeople(tx);
  const relation = language === 'en' ? relationEn : relationZh;
  return [
    ...plans.map(({ id, title, date }) => ({ key: `event:${id}` as const, title, date })),
    ...people.map(person => ({
      key: `person:${person.id}` as const,
      title: [
        named(person),
        relation[person.relation],
        ...person.aliases.filter(alias => alias !== named(person))
      ].join(language === 'en' ? ', ' : '，')
    })),
    ...(await notesInUse(tx)).map(({ id, text }) => ({ key: `note:${id}` as const, title: text }))
  ].slice(0, recallListLimit);
}

// The chosen things as the reply may use them, at most `limit`: plans first, the nearest before the rest.
export async function recalled(
  tx: Transaction,
  a: Account,
  keys: readonly RecallEntry['key'][],
  at: Date,
  language: ReplyLanguage,
  limit: number
) {
  const none = { lines: [] as string[], used: [] as string[], sources: [] as number[] };
  if (!a.memory || !keys.length || limit < 1) return none;
  const en = language === 'en';
  const has = (kind: string) => keys.some(key => key.startsWith(`${kind}:`));
  const plans = has('event') ? (await comingPlans(tx, a, at)).filter(({ id }) => keys.includes(`event:${id}`)) : [];
  const shown = plans.slice(0, limit);
  const result = { ...none, used: shown.map(({ id }) => `event:${id}`), sources: shown.map(p => p.source_no) };
  const [plan] = shown;
  const today = localDate(at, a.timezone ?? 'UTC');
  if (shown.length > 1) result.lines = [severalPlans(shown, language, today)];
  else if (plan) result.lines = [maybePlan(plan, language, today)];
  const people = has('person') ? await currentPeople(tx) : [];
  const notes = has('note') ? await notesInUse(tx) : [];
  // The rest in the order the model gave them, which is best first.
  for (const key of keys) {
    if (result.used.length >= limit) break;
    const person = people.find(({ id }) => key === `person:${id}`);
    const note = notes.find(({ id }) => key === `note:${id}`);
    if (person) {
      const relation = (en ? relationEn : relationZh)[person.relation];
      const color = person.favoriteColor;
      result.lines.push(
        en
          ? `The user may be talking about ${named(person)}, their ${relation}.${color ? ` A favorite color is known: ${color}.` : ''} Nothing else is known about them; do not invent it. If it does not fit, do not mention it.`
          : `用户说的可能是${named(person)}（${relation}）。${color ? `已知喜欢的颜色是${color}。` : ''}其他情况都不知道，不要编造。对不上时不要提。`
      );
      result.sources.push(...person.sources);
    } else if (note) {
      result.lines.push(noteLine(language, note, a.timezone));
      result.sources.push(note.source);
    } else continue;
    result.used.push(key);
  }
  return result;
}

// “你都知道我些啥”: everything a reply may use, also what was confirmed (MOMO-US-114). With the keys it rests on, so that
// forgetting one of them removes the reply.
export async function allSaved(tx: Transaction, t: Source, a: Account, at: Date, language: ReplyLanguage) {
  const none = { facts: [] as SavedFact[], keys: [] as string[], sources: [] as number[] };
  if (!a.memory) return none;
  const facts = await savedFacts(tx, t, at, 'all');
  const plans = await comingPlans(tx, a, at);
  const people = await currentPeople(tx);
  const traits = await confirmedTraits(tx, a);
  const notes = await notesInUse(tx);
  const today = localDate(at, a.timezone ?? 'UTC');
  const relation = language === 'en' ? relationEn : relationZh;
  const about = (person: ConfirmedPerson) => {
    const who = named(person);
    const what = relation[person.relation];
    return language === 'en' ? `${who} (${what})` : `${who}（${what}）`;
  };
  return {
    facts: [
      ...facts.map(fact => ({ key: fact.fact_key, value: fact.value! })),
      ...people.map(person => ({ key: 'person' as const, value: about(person) })),
      // The user reads this list as well, so what was called off is said to them and not about them.
      ...plans.map(({ off, ...plan }) => ({
        key: 'plan' as const,
        value: `${planLabel(plan, today, language)}${off ? saidOff[language] : ''}`
      })),
      ...traits.map(({ proposal }) => ({ key: 'habit' as const, value: proposal.value })),
      ...((await confirmedHabit(tx, a))
        ? [
            {
              key: 'habit' as const,
              value: language === 'en' ? 'fewer questions about everyday moments' : '分享日常时少问问题'
            }
          ]
        : []),
      // The plans are listed with the days they have now.
      ...notes.map(note => ({ key: 'note' as const, value: noteInList(language, note, a.timezone) }))
    ],
    keys: [
      ...facts.map(fact => fact.fact_key),
      ...people.map(({ id }) => `person:${id}`),
      ...plans.map(({ id }) => `event:${id}`),
      ...traits.map(({ id }) => `trait:${id}`),
      ...notes.map(({ id }) => `note:${id}`)
    ],
    sources: [
      ...facts.map(fact => fact.source_no),
      ...people.flatMap(({ sources }) => [...sources]),
      ...plans.map(plan => plan.source_no),
      ...traits.flatMap(({ sources }) => [...sources]),
      ...notes.map(({ source }) => source)
    ]
  };
}
// “我跟你说过我猫叫啥没” names nobody, and the cat is the pet on record.
export async function peopleAskedFor(tx: Transaction, a: Account, input: string): Promise<RecallEntry['key'][]> {
  if (!a.memory || withheld(input)) return [];
  const text = simplified(input);
  return (await currentPeople(tx))
    .filter(({ relation }) => relationCues[relation].test(text))
    .map(({ id }) => `person:${id}` as const);
}
