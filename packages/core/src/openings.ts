// When Momo speaks first, and what it says (MOMO-US-308, D-49). Pure functions: no database, no network. No model takes
// part in either. What is asked about is always a plan the user confirmed, so nothing here can make one up.
import { localDate, overlaps, shiftDate } from './events.js';
import { reportsHardship } from './feelings.js';
import type { ReplyLanguage } from './language.js';

export const openingPolicy = 'ask-1';
// Provisional (暂定) until the owner sets them, see requirements/plans/2026-12-17-parameters.md.
export const openingRules = {
  // The user's own clock, from nine until just before eight in the evening.
  fromHour: 9,
  untilHour: 20,
  // Whoever said something this recently is not interrupted.
  quietHours: 2,
  perWeek: 2,
  // Put away after this many days without an answer.
  openDays: 3,
  // After this many in a row without an answer, the switch goes off.
  ignoredInARow: 2,
  // How many messages after the answer still know what was asked.
  carryTurns: 6
} as const;

// A time zone nobody knows is no time at all, so nothing is ever said there.
function localHour(at: Date, zone: string) {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', hourCycle: 'h23' }).format(at));
}
export function knownZone(zone: string | null): zone is string {
  if (!zone) return false;
  try {
    return !!new Intl.DateTimeFormat('en-GB', { timeZone: zone });
  } catch {
    return false;
  }
}
// Plans have a day and no hour, so the question waits for the day after: nobody is asked how it went on the way there.
export type OpeningDay = { date: string; phase: 'early' | 'open' | 'late' };
export function openingDay(at: Date, zone: string | null): OpeningDay | undefined {
  if (!knownZone(zone)) return;
  const hour = localHour(at, zone);
  const phase = hour < openingRules.fromHour ? 'early' : hour < openingRules.untilHour ? 'open' : 'late';
  return { date: shiftDate(localDate(at, zone), -1), phase };
}
// Turned on after nine on the day itself is too late for that day. Otherwise turning it off and on again would bring back
// what was dropped.
export function agreedInTime(since: Date | undefined, at: Date, zone: string) {
  if (!since) return false;
  const [then, now] = [localDate(since, zone), localDate(at, zone)];
  return then < now || (then === now && localHour(since, zone) < openingRules.fromHour);
}
// The user has already said how it went, or that the day was hard. Both are read off the messages there and then, and
// neither is written down.
export const alreadyTold = (title: string, messages: readonly string[]) =>
  messages.some(message => overlaps(title, message) || reportsHardship(message));

export const openingTemplates = ['smooth', 'after'] as const;
export type OpeningTemplate = (typeof openingTemplates)[number];
// Things that go well or badly are asked about that way. Everything else gets the open question.
const canGoWell =
  /面试|考|答辩|演讲|汇报|比赛|演出|路演|上台|\b(?:interview|exam|test|presentation|talk|race|match)\b/i;
export const openingTemplate = (title: string): OpeningTemplate => (canGoWell.test(title) ? 'smooth' : 'after');

const spokenDay = (date: string, language: ReplyLanguage) => {
  const [, month, day] = date.split('-').map(Number) as [number, number, number];
  return language === 'en'
    ? new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(date))
    : `${month}月${day}日`;
};
export type OpeningSubject = { template: OpeningTemplate; title: string; date: string };
// The question as it is shown. Only which sentence and which plan are stored, so a plan that is forgotten takes the
// question with it. It may be read days later: then it names the day.
export function openingText({ template, title, date }: OpeningSubject, today?: string) {
  // A title is too short to tell the language of a whole message from, but not its letters.
  const language = /\p{Script=Han}/u.test(title) ? 'zh-CN' : 'en';
  const yesterday = !today || shiftDate(date, 1) === today;
  if (language === 'en') {
    const day = yesterday ? 'yesterday' : `on ${spokenDay(date, language)}`;
    return template === 'smooth'
      ? `You had “${title}” ${day}. Did it go well?`
      : `You planned “${title}” for ${yesterday ? day : spokenDay(date, language)}. How did it turn out?`;
  }
  const day = yesterday ? '昨天' : spokenDay(date, language);
  return template === 'smooth' ? `${day}是你说的「${title}」，顺利吗？` : `${day}你要「${title}」，后来怎么样？`;
}
// What the model is told while the two talk about it. Facts only: everything in that list is read as data.
export const openingLine = ({ title, date }: Omit<OpeningSubject, 'template'>, language: ReplyLanguage) =>
  language === 'en'
    ? `You asked the user first how “${title}” went. It was planned for ${date}, and that day is over. Only the plan and its date are known.`
    : `你主动问过用户「${title}」怎么样了。那是 ${date} 的安排，日子已经过了。只知道安排和日期。`;
// What to do about it, which is an instruction. `first`: this message is the answer itself, and “挂了” or “Great!” says
// nothing without the question. What happened is the user's to tell, and so is whether it happened at all.
export function openingRule(title: string, language: ReplyLanguage, first: boolean) {
  if (language === 'en')
    return `${
      first
        ? `You have just asked how “${title}” went, and this message is the answer, however short. It is not a goodbye or a new topic. Respond to that answer, in English.`
        : `You asked how “${title}” went, and the user has answered.`
    } Do not speak of it as still to come. Only if the user says it was moved has it not happened yet, and then do not ask how it went. Speak as yourself, never as the user. Do not add what happened there, and do not say the user told you anything they did not.`;
  return `${
    first
      ? `你刚问过「${title}」怎么样，用户这句话就是回答，再短也是。不是道别，也不是换话题。先回应这个回答。`
      : `你问过「${title}」怎么样，用户已经回答过。`
  }不要说成还没发生。只有用户说改期了才是还没发生，那就别问结果。用你自己的身份说话，不要替用户补经过、感受和结果，也不要说用户讲过没讲过的事。`;
}
// A message from before the day still says “明天要面试”, and no message carries its date. Read a day later, the plan would lie
// ahead again.
const ahead = /明天|明早|明晚|明儿|后天|\btomorrow\b/i;
export const saysAhead = (title: string, { input, reply }: { input: string; reply: string }) =>
  ahead.test(`${input}\n${reply}`) && (overlaps(title, input) || overlaps(title, reply));
