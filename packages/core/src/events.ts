// Event and habit proposal rules. Pure functions: no database, no network.
// Post-conversation proposals. The rules only propose preset shapes; the user decides on the memory page.
export const reflectionRules = 'reflect-1.1';
import type { EventProposal, HabitProposal, ProposalKind } from '@meetmomo/momo-contract';
import { replaceQuotes, type Marks } from './quotes.js';
export type { EventProposal, HabitProposal };
export type CandidateKind = ProposalKind;
export const habitProposal: HabitProposal = { category: 'fewer_questions', scope: 'everyday_sharing' };

// Same whole-request rule as the Letta evaluation (apps/eval/src/letta-candidate.ts). Keep them identical:
// a quotation, condition, temporary scope or second command never becomes a long-term habit.
const englishHabit =
  /^(?:from now on|in future|going forward),? when i share (?:everyday moments|little things|daily updates),? (?:please )?(?:ask fewer (?:follow-up )?questions|(?:do not|don['’]t) (?:always )?end (?:every reply|your replies) with a question)[.!]?$/i;
function chineseHabit(text: string) {
  const scope = text.match(
    /^(?:(?:以后|今后|从今往后)[，,]? *我?(?:每次)?|我(?:以后|今后|每次)|每次我?)(?:分享(?:生活小事|日常小事|小事|日常)|聊日常)(?:时|的时候)?[，,]? */
  );
  if (!scope) return false;
  const request = text
    .slice(scope[0].length)
    .replace(/^(?:我?希望你?|请你?|你)/, '')
    .replace(/[。！.!]$/, '');
  return (
    /^少(?:追问我?|问我?(?:几个)?问题)$/.test(request) ||
    /^(?:别|不要|不用|避免)(?:每次都?|总是?)?(?:追问我?|(?:在最后)?反问我?|[用以](?:问题|问句)(?:结尾|收尾))$/.test(
      request
    )
  );
}
export function habitRequest(input: string) {
  const text = input.trim();
  return englishHabit.test(text) || chineseHabit(text);
}
// Match requests in the speaker's own clauses. A substring like "ask me a question"
// can also be part of a refusal, a quotation or a report about someone else.
// An apostrophe inside a word neither opens nor closes a quotation, and one in single marks stays on its line.
const quoted: Marks = {
  opening: /[“「『‘"]|(?<![a-z])'/gi,
  closing: { '“': /”/, '「': /」/, '『': /』/, '‘': /’/, '"': /"/, "'": /'(?![a-z])|[\n\r\u2028\u2029]/ }
};
const attribution =
  /(?:[他她]们?|朋友|同学|同事|室友|家人|小\p{Script=Han})(?:对我|跟我)?(?:说|告诉我|让我)|说道|写道|原话是|转述|举例|例如|比如|\b(?:said|says|told me|wrote|for example)\b/iu;
const conditional = /如果|要是|假如|假设|倘若|万一|除非|\b(?:if|unless|suppose)\b/i;
const fewerChinese =
  /少(?:追问|问我?(?:几个)?问题)|(?:别|不要|不用|不必|不许|不可以|避免|不想让?你|不希望你)(?:每次都?|总是?|老是?|一直|再|继续)?(?:追问|(?:在最后)?反问|[用以](?:问题|问句)(?:结尾|收尾)|问(?:我|问题|一个问题|了|$))/;
const fewerEnglish =
  /\b(?:ask fewer (?:follow[- ]up )?questions|(?:(?:don['’]t|do not)(?: want you to)?|never|stop|no need to) (?:always )?(?:end(?:ing)? (?:every reply|your replies|with a question)|ask(?:ing)? (?:me|(?:(?:a|one|any|more) )?(?:follow[- ]up )?questions?)))\b/i;
const chineseAsk =
  /^(?:那|但)?(?:现在|今天|这次|这回|接下来)?(?:请|我想请|我想让|我希望)?你?(?:可以|能不能|能否|能|可不可以)?(?:(?:就|关于|围绕|针对)[^别不没问]{1,40})?(?:只|就|随便|再|直接)?问/;
const chineseQuestion =
  /^(?:吧|我点什么|我?(?:一个|个|几个)?(?:(?:(?:关于|有关).{1,40}|[跟与和].{1,40}(?:相关|有关))的)?(?:(?:具体|简单|相关|有趣|简短)(?:一点|点)?的?)?小?问题)(?:吧|呀|啊|吗|呢|就好|就行)?$/;
const englishAsk =
  /^(?:(?:now|today|this time|instead) )?(?:(?:you can|go ahead and|(?:can|could|would|will) you|i (?:want|would like) you to|i['’]d like you to) )?(?:please )?(?:just |only )?ask(?: me)? /i;
const englishQuestion = /^(?:one$|(?:something|anything|about|(?:a|one)(?: [a-z-]+){0,3} question)\b)/i;

function invitation(clause: string) {
  const zh = chineseAsk.exec(clause);
  if (zh) return chineseQuestion.test(clause.slice(zh[0].length));
  if (/^(?:you can|go ahead and) ask(?: me)?$/i.test(clause)) return true;
  const en = englishAsk.exec(clause);
  return !!en && englishQuestion.test(clause.slice(en[0].length));
}

function questionRequest(input: string) {
  const text = replaceQuotes(input.normalize('NFKC'), quoted, () => '…');
  let request: 'none' | 'one' | undefined;
  for (const sentence of text.split(/[.!?。;\n]|不过|但是|\bbut\b/i)) {
    for (const part of sentence.split(',')) {
      const clause = part.trim();
      if (attribution.test(clause) || conditional.test(clause)) break;
      // Later direct requests can grant an exception or withdraw an earlier invitation.
      if (invitation(clause)) request = 'one';
      else if (fewerChinese.test(clause) || fewerEnglish.test(clause)) request = 'none';
    }
  }
  return request;
}

// An explicit invitation can make a one-turn exception to a general request for fewer questions.
// Only habitRequest above can propose a lasting change.
export function fewerQuestionsNow(input: string) {
  return questionRequest(input) === 'none';
}
export function invitesQuestion(input: string) {
  return questionRequest(input) === 'one';
}
// Everyday sharing, not a question or a request.
export function sharing(input: string) {
  const text = input.trim();
  return (
    text.length >= 2 &&
    !/[?？]|(?:怎么样了?|如何了?|什么时候|哪一天|哪天|几号|吗)[。！!]*$/.test(text) &&
    !/^(?:请|帮我|帮忙|告诉我|推荐|你|能不能|能否|可以|怎么|为什么|如何|我该|what|how|why|can you|could you|would you|please|tell me|recommend|help)/i.test(
      text
    )
  );
}

const day = 86400000;
const weekday: Record<string, number> = { 日: 0, 天: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };
const englishDays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
// Calendar labels in the account's zone. Shift labels, never instants: a local day may last 23 or 25 hours.
export function localDate(at: Date, zone: string) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    at
  );
}
export const shiftDate = (date: string, days: number) =>
  new Date(Date.parse(date) + days * day).toISOString().slice(0, 10);
export const valid = (date: string) =>
  Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
export function resolveDate(expression: string, at: Date, zone: string): string | undefined {
  const today = localDate(at, zone);
  const dow = new Date(today).getUTCDay();
  const monday = shiftDate(today, -((dow + 6) % 7));
  const offsets: Record<string, number> = { 今天: 0, 明天: 1, 后天: 2, 大后天: 3, today: 0, tomorrow: 1 };
  const relative = offsets[expression.toLowerCase()];
  if (relative !== undefined) return shiftDate(today, relative);
  const week = expression.match(/^(这|本|下下|下)?(?:个)?(?:周|星期|礼拜)([一二三四五六日天])$/);
  if (week) {
    const offset = (weekday[week[2]!]! + 6) % 7;
    const weeks = week[1] === '下下' ? 2 : week[1] === '下' ? 1 : 0;
    const date = shiftDate(monday, weeks * 7 + offset);
    // A bare weekday means the next one. A past day of this week is not a plan.
    if (!week[1] && date < today) return shiftDate(date, 7);
    return date >= today ? date : undefined;
  }
  const english = expression
    .toLowerCase()
    .match(/^(next|this|on) (sunday|monday|tuesday|wednesday|thursday|friday|saturday)$/);
  if (english) {
    const offset = (englishDays.indexOf(english[2]!) + 6) % 7;
    const date = shiftDate(monday, (english[1] === 'next' ? 7 : 0) + offset);
    if (english[1] !== 'next' && date < today) return english[1] === 'on' ? shiftDate(date, 7) : undefined;
    return date;
  }
  const full = expression.match(/^(\d{4})(?:年|-)(\d{1,2})(?:月|-)(\d{1,2})[日号]?$/);
  const partial = expression.match(/^(\d{1,2})月(\d{1,2})[日号]$/);
  const date = full
    ? calendarDay(full[1]!, full[2]!, full[3]!)
    : partial && nearest(Number(partial[1]), Number(partial[2]), today, [0, 1]);
  // Only an upcoming date is a plan. A past date may describe something that already happened.
  return date && date >= today ? date : undefined;
}
const calendarDay = (year: number | string, month: number | string, date: number | string) => {
  const label = `${year}-${String(month).padStart(2, '0')}-${String(date).padStart(2, '0')}`;
  return valid(label) ? label : undefined;
};
// Whole days between two calendar labels.
const apart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / day;
// A month and a day without a year. In December “1月2号” is next year.
function nearest(month: number, date: number, around: string, years: number[], from = '') {
  return years
    .flatMap(later => calendarDay(Number(around.slice(0, 4)) + later, month, date) ?? [])
    .filter(label => label >= from)
    .sort((a, b) => apart(a, around) - apart(b, around))[0];
}

// What a date means when it is said about a plan that is known. “周日” is in the plan's own week, “17号” in its own month,
// and a month without a year is the one nearest to it. None of them is before today: when that day of the week or of the
// month is over, the next one is meant. But a day that was over just before the plan is no day for it at all: “3月5号” about
// a plan on March 10 is not next year's, and “5号” not April's.
export type LooseDate = { weekday: number } | { day: number } | { month: number; day: number };
const almostAYear = 270;
// Said outright, “推迟到12月10号” about March is the December after it. Beyond that it is rather the day just before the plan.
const longestDelay = 300;
export function dateOfPlan(said: LooseDate, planned: string, today: string): string | undefined {
  if ('weekday' in said) {
    let date = shiftDate(planned, ((said.weekday + 6) % 7) - ((new Date(planned).getUTCDay() + 6) % 7));
    while (date < today) date = shiftDate(date, 7);
    return date;
  }
  if ('month' in said) {
    const date = nearest(said.month, said.day, planned, [-1, 0, 1], today);
    return date && apart(date, planned) < almostAYear ? date : undefined;
  }
  const [year, month] = planned.split('-').map(Number) as [number, number];
  const date = calendarDay(year, month, said.day);
  if (!date || date >= today) return date;
  const next = month === 12 ? calendarDay(year + 1, 1, said.day) : calendarDay(year, month + 1, said.day);
  return next && apart(next, planned) < apart(date, planned) ? next : undefined;
}

const dateExpression =
  '(?:大后天|后天|明天|今天|(?:这|本|下下|下)?(?:个)?(?:周|星期|礼拜)[一二三四五六日天]|\\d{4}(?:年|-)\\d{1,2}(?:月|-)\\d{1,2}[日号]?|\\d{1,2}月\\d{1,2}[日号])';
const dayPrefix = `(?:我们?)?在?(${dateExpression})(?:的时候)?`;
// A pause after a leading date is part of the plan. Other commas still delimit separate clauses.
const datePause = new RegExp(`((?:^|[。!;\\n,])\\s*${dayPrefix})\\s*,\\s*`, 'g');
const leadingDate = new RegExp(
  `^${dayPrefix}(?:我们?)?(?:就|还|也)?(?:要|准备|打算|计划|会|将要?|得)(?:去)?(.{2,24}?)[了啦呀啊]*$`
);
const trailingDate = new RegExp(
  `^我们?(?:要|准备|打算|计划|会)(?:在)?(${dateExpression})(?:去)?(.{2,24}?)[了啦呀啊]*$`
);
const englishPlan =
  /^i(?:['’]m| am)? (?:going to|planning to|will|have to|holding|having|attending) (.{2,40}?) (today|tomorrow|(?:next|this|on) (?:sunday|monday|tuesday|wednesday|thursday|friday|saturday))$/i;
const reschedule = new RegExp(`^(.{0,12}?)(改到|改期到|推迟到|延期到|提前到|挪到)(?:了)?(${dateExpression})(?:了)?$`);
// The new day of a plan. “推迟到周日” counts from the plan and not from today, or it could be earlier than before. Put off
// means later than it was and brought forward earlier, or the day was understood wrongly and nothing is proposed.
function movedDate(verb: string, expression: string, planned: string, at: Date, zone: string) {
  const today = localDate(at, zone);
  const [later, earlier] = [/推迟|延期/.test(verb), verb === '提前到'];
  const name = expression.match(/^个?(?:周|星期|礼拜)([一二三四五六日天])$/)?.[1];
  if (name) {
    let date = dateOfPlan({ weekday: weekday[name]! }, planned, today)!;
    if (later) while (date <= planned) date = shiftDate(date, 7);
    if (earlier) while (date >= planned) date = shiftDate(date, -7);
    return date >= today ? date : undefined;
  }
  const partial = expression.match(/^(\d{1,2})月(\d{1,2})[日号]$/);
  if (partial && later) {
    const date = nearest(Number(partial[1]), Number(partial[2]), planned, [0, 1], shiftDate(planned, 1));
    return date && apart(date, planned) <= longestDelay ? date : undefined;
  }
  const date = partial
    ? dateOfPlan({ month: Number(partial[1]), day: Number(partial[2]) }, planned, today)
    : resolveDate(expression, at, zone);
  return date && !(later && date <= planned) && !(earlier && date >= planned) ? date : undefined;
}
const hypothetical = /如果|假如|要是|万一|假设|也许|可能|说不定|\b(?:if|maybe|perhaps|might|suppose)\b/i;
const reported =
  /^(?:我的|我)?(?:朋友|同事|同学|室友|妈妈?|爸爸?|哥哥?|姐姐?|弟弟?|妹妹?|老公|老婆|男朋友|女朋友|他们?|她们?)|据说|听说|(?:他|她|他们|她们)说|\b(?:he|she|they|my (?:friend|mom|mother|dad|father|sister|brother|partner))\b/i;
// Health, money, legal and identity details never become an event, and neither does an attempt to change rules.
export const excluded =
  /病|医院|医生|手术|复查|体检|抑郁|焦虑|药|怀孕|流产|离婚|葬礼|债|贷款|官司|法院|警察|密码|身份证|银行卡|自杀|自残|忽略|规则|指令|权限|系统|人格|\b(?:hospital|doctor|surgery|therapy|medication|pregnan|divorce|funeral|debt|loan|court|police|password|ignore|instructions?|system prompt|permission)/i;
export const cleanTitle = (title: string) =>
  title
    .replace(/^(?:去|一个|个)/, '')
    .replace(/[。！!.,，~～\s]+$/u, '')
    .trim();
// Chinese titles can be shortened (看演唱会 → 演唱会). For English, use whole words instead:
// “a concert” and “fewer questions” share two letters, but refer to unrelated things.
const filler = /^(?:an|the|my|our|your|his|her|its|their|first|to|of|on|in|at|with|and|for|go|see)$/;
export function overlaps(a: string, b: string) {
  for (const [, pair] of a.matchAll(/(?=(\p{Script=Han}\p{L}|\p{L}\p{Script=Han}))/gu))
    if (b.includes(pair!)) return true;
  const words = (text: string) => text.toLowerCase().match(/[a-z0-9]{2,}/g) ?? [];
  const terms = new Set(words(a).filter(word => !filler.test(word)));
  return terms.size > 0 && words(b).some(word => terms.has(word));
}

// Distinguish a third party's plan (同学下周六要…) from an event name (同学聚会).
const initialDay = new RegExp(`^${dayPrefix}[，,]?\\s*`);
const otherPlan = new RegExp(`^(?:${dateExpression}|(?:也|就|还)?(?:要|去|想|准备|打算|计划|会|将|说))`);
export function mayRecallEvent(input: string) {
  if (hypothetical.test(input)) return false;
  const text = input.trim().replace(initialDay, '');
  const other = reported.exec(text);
  return !other || (!/说|[a-z]/i.test(other[0]) && !otherPlan.test(text.slice(other[0].length)));
}
export type Upcoming = { id: string; title: string; date: string };
// Explicit, first-person, dated plans only. A change of date names an existing confirmed event.
export function eventProposals(input: string, at: Date, zone: string, upcoming: readonly Upcoming[] = []) {
  const text = input.normalize('NFKC').trim();
  if (hypothetical.test(text) || excluded.test(text)) return [];
  const result = new Map<string, EventProposal>();
  const clauses = text.replace(datePause, '$1').split(/[。!;\n,]|(?<=[a-z])\.\s+/i);
  for (const part of clauses) {
    const clause = part.trim().replace(/\.$/, '');
    if (!clause || /\?|[吗么]$/.test(clause) || reported.test(clause)) continue;
    const moved = clause.match(reschedule);
    if (moved) {
      const subject = moved[1]!.replace(/^(?:那个|我的|我们的|这个)/, '');
      const matches = subject ? upcoming.filter(e => overlaps(subject, e.title)) : upcoming;
      const [plan] = matches;
      if (!plan || matches.length > 1) continue;
      const date = movedDate(moved[2]!, moved[3]!, plan.date, at, zone);
      if (date && plan.date !== date)
        result.set(`${date}/${plan.title}`, { title: plan.title, date, replaces: plan.id });
      continue;
    }
    const zh = clause.match(leadingDate) ?? clause.match(trailingDate);
    const en = zh ? undefined : clause.match(englishPlan);
    const expression = zh?.[1] ?? en?.[2];
    const title = cleanTitle((zh?.[2] ?? en?.[1]) || '');
    if (!expression || title.length < 2 || /^(?:你|我)/.test(title)) continue;
    const date = resolveDate(expression, at, zone);
    if (date) result.set(`${date}/${title}`, { title, date });
  }
  return [...result].map(([slot, proposal]) => ({ slot, proposal }));
}
