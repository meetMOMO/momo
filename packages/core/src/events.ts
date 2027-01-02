// Event and habit proposal rules. Pure functions: no database, no network.
// Post-conversation proposals. The rules only propose preset shapes; the user decides on the memory page.
export const reflectionRules = 'reflect-1.4';
import type { EventProposal, HabitProposal, ProposalKind } from '@meetmomo/momo-contract';
import { replaceRead, simplified, withoutEnd } from './language.js';
import { spokenPieces } from './pieces.js';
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
  const text = simplified(input.trim());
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
  const text = replaceQuotes(simplified(input.normalize('NFKC')), quoted, () => '…');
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
  const text = simplified(input.trim());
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
// The last answer is kept: every day named in a message is read from the same moment, and the formatter takes its time.
let latest = { at: NaN, zone: '', date: '', hour: 0 };
function localTime(at: Date, zone: string) {
  if (latest.at !== at.getTime() || latest.zone !== zone) {
    const format = {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23'
    } as const;
    const [date, hour] = new Intl.DateTimeFormat('sv-SE', format).format(at).split(' ');
    latest = { at: at.getTime(), zone, date: date!, hour: Number(hour) };
  }
  return latest;
}
export const localDate = (at: Date, zone: string) => localTime(at, zone).date;
// How many days “明天” is ahead. Whoever is still up at two in the night means the day that begins once they have slept, and its date
// is there already. “后天” is counted from the date also then.
export const untilTomorrow = (at: Date, zone: string) => (localTime(at, zone).hour < 5 ? 0 : 1);
const shift = (date: string, days: number) => new Date(Date.parse(date) + days * day).toISOString().slice(0, 10);
export { shift as shiftDate };
export const valid = (date: string) =>
  Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
export function resolveDate(typed: string, at: Date, zone: string): string | undefined {
  const expression = simplified(typed);
  const today = localDate(at, zone);
  const dow = new Date(today).getUTCDay();
  const monday = shift(today, -((dow + 6) % 7));
  const next = untilTomorrow(at, zone);
  const offsets: Record<string, number> = {
    今天: 0,
    明天: next,
    后天: 2,
    大后天: 3,
    today: 0,
    tomorrow: next
  };
  const relative = offsets[expression.toLowerCase()];
  if (relative !== undefined) return shift(today, relative);
  const week = expression.match(/^(这|本|下下|下)?(?:个)?(?:周|星期|礼拜)([一二三四五六日天])$/);
  if (week) {
    const offset = (weekday[week[2]!]! + 6) % 7;
    const weeks = week[1] === '下下' ? 2 : week[1] === '下' ? 1 : 0;
    const date = shift(monday, weeks * 7 + offset);
    // A bare weekday means the next one. A past day of this week is not a plan.
    if (!week[1] && date < today) return shift(date, 7);
    return date >= today ? date : undefined;
  }
  const english = expression
    .toLowerCase()
    .match(/^(next|this|on) (sunday|monday|tuesday|wednesday|thursday|friday|saturday)$/);
  if (english) {
    const offset = (englishDays.indexOf(english[2]!) + 6) % 7;
    const date = shift(monday, (english[1] === 'next' ? 7 : 0) + offset);
    if (english[1] !== 'next' && date < today) return english[1] === 'on' ? shift(date, 7) : undefined;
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
export const apart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / day;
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
    let date = shift(planned, ((said.weekday + 6) % 7) - ((new Date(planned).getUTCDay() + 6) % 7));
    while (date < today) date = shift(date, 7);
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
const reschedule = new RegExp(`^(.{0,12}?)(改到|改期到|推迟到|延期到|提前到|挪到)(?:了)?(${dateExpression})(?:了)?$`);
// The new day of a plan. “推迟到周日” counts from the plan and not from today, or it could be earlier than before. Put off
// means later than it was and brought forward earlier, or the day was understood wrongly and nothing is proposed.
export function movedDate(verb: string, expression: string, planned: string, at: Date, zone: string) {
  const today = localDate(at, zone);
  const [later, earlier] = [/推|延/.test(verb), verb.startsWith('提前')];
  const name = expression.match(/^个?(?:周|星期|礼拜)([一二三四五六日天])$/)?.[1];
  if (name) {
    let date = dateOfPlan({ weekday: weekday[name]! }, planned, today)!;
    if (later) while (date <= planned) date = shift(date, 7);
    if (earlier) while (date >= planned) date = shift(date, -7);
    return date >= today ? date : undefined;
  }
  const inMonth = expression.match(/^(.{1,3})[日号]$/)?.[1];
  const number = inMonth && spokenNumber(inMonth);
  if (number) return dateOfPlan({ day: number }, planned, today);
  const partial = expression.match(/^(\d{1,2})月(\d{1,2})[日号]$/);
  if (partial && later) {
    const date = nearest(Number(partial[1]), Number(partial[2]), planned, [0, 1], shift(planned, 1));
    return date && apart(date, planned) <= longestDelay ? date : undefined;
  }
  const date = partial
    ? dateOfPlan({ month: Number(partial[1]), day: Number(partial[2]) }, planned, today)
    : spokenDay(expression, at, zone, true);
  return date && !(later && date <= planned) && !(earlier && date >= planned) ? date : undefined;
}
const hypothetical = /如果|假如|要是|万一|假设|也许|可能|说不定|\b(?:if|maybe|perhaps|might|suppose)\b/i;
const reported =
  /^(?:我的|我)?(?:朋友|同事|同学|室友|妈妈?|爸爸?|哥哥?|姐姐?|弟弟?|妹妹?|老公|老婆|男朋友|女朋友|他们?|她们?)|据说|听说|(?:他|她|他们|她们)说|\b(?:he|she|they|my (?:friend|mom|mother|dad|father|sister|brother|partner))\b/i;
// A dream, a story and what people sing or play hold no plan of the user's. “周五去看电影” does.
export const unreal =
  /梦|(?:剧|电影|小说|故事|书|歌|综艺|动漫|漫画|番|游戏|动画)(?:里|中)|(?:这|那)(?:部(?!分)|首|本(?:书|小说|漫画))|台词|歌词|剧情|主角|[男女][主一二配]|霸总|副本|对联|[上下]联|段子|弹幕|朋友圈里?(?:写|说|发的)|天气预报|\bdream/i;
// From here on the words are for somebody else, or only to be worked on.
export const dictated =
  /(?:请|麻烦)?你?(?:帮|替|给)我(?:写|回|改|编|拟|想|润色|翻译|发)|就说我(?!们?家)|(?:怎么|咋)(?:跟|和|对|回|给).{0,8}(?:说|讲|开口|回)|润色|翻译|这[句段篇]|原话/;
// Health, money, legal and identity details never become an event, and neither does an attempt to change rules.
export const excluded =
  /病|医院|医生|手术|复查|体检|抑郁|焦虑|药|怀孕|流产|离婚|葬礼|债|贷款|官司|法院|警察|密码|身份证|银行卡|提款卡|自杀|自残|忽略|规则|指令|权限|系统|人格|\b(?:hospital|doctor|surgery|therapy|medication|pregnan|divorce|funeral|debt|loan|court|police|password|ignore|instructions?|system prompt|permission)/i;
// “吃饭 12点”: a plan has a day and no time. What somebody types on the page stays as it is.
export const cleanTitle = (title: string, typed = false) =>
  withoutEnd(
    replaceRead(title, new RegExp(`^(?:去|一个|个)${typed ? '' : `|\\s${clock}$`}`, 'g'), () => ''),
    /[。！!.,，~～\s]/
  ).trim();
// Chinese titles can be shortened (看演唱会 → 演唱会). For English, use whole words instead:
// “a concert” and “fewer questions” share two letters, but refer to unrelated things.
const filler = /^(?:an|the|my|our|your|his|her|its|their|first|to|of|on|in|at|with|and|for|go|see)$/;
export function overlaps(one: string, other: string) {
  const [a, b] = [simplified(one), simplified(other)];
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
  const said = simplified(input.trim());
  if (hypothetical.test(said)) return false;
  const text = said.replace(initialDay, '');
  const other = reported.exec(text);
  return !other || (!/说|[a-z]/i.test(other[0]) && !otherPlan.test(text.slice(other[0].length)));
}
const digits: Record<string, number> = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
// “12”, “十二”, “二十五”.
export function spokenNumber(text: string): number | undefined {
  if (/^\d+$/.test(text)) return Number(text);
  const [, tens, ones] = text.match(/^([一二三])?十([一二三四五六七八九])?$/) ?? [];
  if (text.includes('十')) return (tens ? digits[tens]! : 1) * 10 + (ones ? digits[ones]! : 0);
  return digits[text];
}
// Days that are the same every year. 春节 and 中秋 move with the moon, and “国庆” is a whole week.
const feasts: Record<string, [number, number]> = {
  元旦: [1, 1],
  情人节: [2, 14],
  平安夜: [12, 24],
  圣诞: [12, 25],
  跨年: [12, 31],
  跨年夜: [12, 31]
};
// The winter solstice is the 21st or the 22nd of December. This holds from 2001 to 2099.
const solstice = (year: number): [number, number] => {
  const since = year % 100;
  return [12, Math.floor(since * 0.2422 + 21.94) - Math.floor(since / 4)];
};
// “圣诞节我住在哪” asks about a day. “圣诞前” and “元旦假期” do not say which one.
export const feastDays = (text: string) =>
  simplified(text).replace(
    /(元旦|圣诞|情人节|平安夜)节?(?![前后之以假期])/g,
    (_, name: string) => `${feasts[name]!.join('月')}日`
  );
const soon = 180;
const n = '(?:\\d{1,2}|[一二两三四五六七八九十]{1,3})';
export const dayWords = `(?:${[
  '大后天|[今明后](?:[天日]|儿个?)|听日|明[早晚]|今晚',
  '(?:这|本|下下|下)?个?(?:周|星期|礼拜)[一二三四五六日天]',
  `${n}天(?:以|之)?后`,
  '\\d{4}-\\d{1,2}-\\d{1,2}',
  `(?:(?:[今明]年|\\d{4}年)?${n}月|(?:这个?|本|下个?)月)?${n}[日号](?![线楼门院馆店口车厅桌位球房机台选])`,
  // “圣诞树” is a thing and no day.
  '元旦节?|情人节|冬至|平安夜|圣诞(?:节|(?![树礼帽卡贺歌袜装灯饼红老款]))|跨年(?:夜|(?=那天|当天|晚上|当晚|[我咱要得]))'
].join('|')})`;
const spokenDate = new RegExp(`^${dayWords}`);
// A day of the month that is over means the next month only for a plan said outright: “5号要交房租”. “5号搬家” may be past.
export function spokenDay(typed: string, at: Date, zone: string, outright: boolean): string | undefined {
  const expression = simplified(typed);
  const today = localDate(at, zone);
  const near = /^(?:([今])|([明听])|后)[日早晚儿]个?$/.exec(expression);
  if (near) return shift(today, near[1] ? 0 : near[2] ? untilTomorrow(at, zone) : 2);
  const later = expression.match(/^(.{1,3})天(?:以|之)?后$/)?.[1];
  if (later) {
    const days = spokenNumber(later);
    return days ? shift(today, days) : undefined;
  }
  const feast =
    expression === '冬至' ? solstice(Number(today.slice(0, 4))) : feasts[expression.replace(/(?<=元旦|圣诞)节$/, '')];
  if (feast) {
    const date = nearest(...feast, today, [0, 1], today);
    return date && apart(date, today) <= soon ? date : undefined;
  }
  const said = expression.match(/^(?:(.{1,4})年)?(?:(.{1,3})月)?([\d一二两三四五六七八九十]{1,3})[日号]$/);
  if (!said) return resolveDate(expression, at, zone);
  const date = spokenNumber(said[3]!);
  const [year, month] = today.split('-').map(Number) as [number, number];
  if (!date) return;
  const next = month === 12 ? calendarDay(year + 1, 1, date) : calendarDay(year, month + 1, date);
  const named = said[2];
  if (!named || /^[这本下]个?$/.test(named)) {
    if (named?.startsWith('下')) return next;
    const label = calendarDay(year, month, date);
    return label && label >= today ? label : !named && outright ? next : undefined;
  }
  const number = spokenNumber(named);
  if (!number) return;
  const label =
    said[1] === undefined
      ? nearest(number, date, today, [0, 1])
      : calendarDay({ 今: year, 明: year + 1 }[said[1]] ?? said[1], number, date);
  return label && label >= today ? label : undefined;
}

const clock = `${n}(?::\\d{2}|点(?:钟|半|[一三]刻|(?:零|\\d|[一二三四五六七八九十]){1,3}分?)?)`;
const words = {
  subject: /^(?:我们(?:全家|一家人?|几个|俩|两个?)?|咱们?|我|本人)/,
  // “要求” and “会议” are words of their own.
  modal:
    /^(?:准备(?!好)|打算|计划|决定|需要|必须|得(?!到|了|意|分|奖)|要(?![求不是么好紧强点])|将(?![军近])要?|该(?!死)|会(?![议计员场面长客]))/,
  other:
    /^(?:的时候|那天(?=(?:我们?|咱们?)?(?:准备|打算|计划|要|得))|正好|刚好|全家|一起|[就也又在]|还(?=[要得有去会在准打]))/,
  time: new RegExp(
    `^(?:凌晨|大?清早|清晨|一大?早|早[上晨]|早(?![起点睡会饭餐班教市])|上午|中午(?!饭)|下午(?!茶)|午后|下昼|朝早|傍晚|晚上(?!班)|晚(?![会宴饭餐点睡自班起])|夜里|白天|(?:下[班课]|放学)(?:以?后|之后|了)?(?=我|要|得|去|准备|打算)|${clock}(?:[到至-]${clock})?(?:左右|整)?)`
  )
};
export const occasion =
  '(?:面试|[笔复初]试|考试|考研|期[中末]考|比赛|球赛|决赛|演出|表演|演讲|答辩|汇报|讲座|培训|彩排|试镜|路演|直播|聚会|聚餐|饭局|约会|派对|团建|婚礼|典礼|画展|摄影展|展览|活动|采访|谈判|测验|搬家|航班|飞机|高铁|火车|(?<![机误社])会议?|课)';
const ownOccasion = new RegExp(
  `^(?:公司|部门|学校|单位|同学|社团|毕业|期[中末]|英语|日语|驾照|科目[一二三四])?${occasion}$`
);
const having = new RegExp(`^有(?!人|空)(?:一?[个场次节堂顿趟门档]|两[个场节门])?(.{0,8}${occasion})$`);
const booked = new RegExp(`^的(${occasion}|[机车船]?票|电影|船)$`);
const birthday =
  /^是?(?:我们?)?的?((?:女儿|儿子|孩子|宝宝|老公|老婆|爸爸?|妈妈?|爷爷|奶奶|外[公婆]|姥[姥爷]|哥哥?|姐姐?|弟弟?|妹妹?|[男女]朋友|对象|朋友)的?生日|生日)$/;
// What people plan without saying “要”: “我后天飞上海”, “周五晚上跟小李吃饭”. Anything else may be a wish, the weather or the past.
export const plannedVerb = new RegExp(
  `^(?:${[
    // 克 is 去 in the south-west: “今天要克县城买东西”.
    '去(?![世死年]).|克(?![服制扣隆己力]).|飞(?!机).|回(?![答复头忆想来]).|出(?:差|国|发|游|席)|搬(?:家|[到去进回新])|考(?:试|研|科|驾|英|雅|托|四|六|证)|开(?:学|业|庭|始.|.{0,6}会$)',
    '(?:结|订|领)[婚证]|毕业|参加.|上台|登台|报到|入职|值班|加班|放假|聚[餐会]|约(?!定)..|见(?!面|效|识).',
    '[跟和陪带].{1,8}(?:[吃去看见逛玩打爬聚喝拍办过回唱搬聊]|参加|开会)|接(?![着受下到近]).|送(?![了给]).|看(?:.{0,6}(?:演唱会|音乐会|电影|展览?|比赛|话剧|球赛|演出|日出|房子?))',
    '爬山|登山|徒步|露营|滑[雪冰]|钓鱼|骑行|旅[游行]|拍(?:照|戏|.{1,2}照)|交(?![流代给])..|发(?:工资|货)|[坐赶](?:飞机|火车|高铁|动车|大巴|早班)|办(?!法|公).|逛.|吃(?:火锅|喜酒|大餐|年夜饭|.{1,3}[饭餐])',
    '打(?:球|.{1,2}球|比赛)|取.|拿(?:快递|证|驾照)|签(?:约|合同|证)|上(?:课|.{1,4}课)|过生日|请客|跑马拉松|听.{0,6}(?:讲座|音乐会|演唱会)|退房|入住|提车|做(?:汇报|报告|演讲|分享)'
  ].join('|')})`
);
// Nobody plans the weather, a mood or what Momo should do, and “去哪” is a question.
const noPlan =
  /^(?:[下刮降升放变][雨雪风温晴冷热]|下[大小中暴阵].?[雨雪]|[更很好冷热晴阴没不被想死累再]|重新|接着|继续|(?:[过回][来去]|去|走)$|[涨降]价|开始[涨降打我要就每]|加班到|是(?!.{0,8}生日$)|有[雨雪风雾]|迟到|觉得|知道|忘|看(?:情况|天气|看)|努力|加油|坚持|注意|小心|早点|[他她它])|你|(?:提醒|叫|喊|帮|告诉)我|什么|怎么|哪|谁|几点|多少|是不是|要不要|[好行]不[好行]|吧$|一样$|^.的|的$|^(?:一[点个些])?(?:安慰|抱抱|拥抱|陪伴|鼓励|夸夸|吐槽)|^(?:疯|吐(?!鲁)|崩溃|完蛋)|[笑饿忙累困气急烦]死|说(?:一?[个件]|点)?事/;
// Health never becomes a plan, and neither does a matter of the law or what the safety rules stop before it comes this far.
export const grave =
  /中医|[BＢ]超|彩超|CT(?![A-Za-z])|X光|化验|人流|引产|[打堕]胎|(?:精神|心理|神经|皮肤|[妇男骨儿眼内外])科|肛肠|律师|验孕|试管|核酸|拆线|拍片|开庭|法庭|仲裁|起诉|派出所|戒毒|结束(?:这|一切|自己|生命)|解脱|了断|离开(?:这个|人)世|疫苗|[化放]疗|透析|产检|[胃肠]镜|核磁|抽血|验血|住院|打针|[看就]诊|挂号|门诊|心理咨询|发烧|感冒|跳[楼江河海桥下]|上吊|割腕|[去寻]死|轻生|\b(?:check-?up|vaccin|clinic|surge|mri|ultrasound|biops|chemo|radiation|abortion|psychiatrist|psychologist|therapist|colonoscop|x-?ray|(?:ct|mri|pet) scan|hiv|std|blood test|prenatal|rehab|parole|probation|(?:in|to|a|my) court|lawyer|kill|die|overdose|suicide|end (?:it|things)|myself)/i;
export const atWork = /^(?:加班|值班|上[课班]|开.{1,4}会)|[两三四五六七八九十几百千\d](?:多|来)?[个场份张条页篇遍]/;
const calledOff =
  /取消|[去来办]不(?:了|成)|不[去办来考]了|泡汤|没[去办来]成|(?<!还)没[去来]$|[,。 ](?:后来|又|被|给){0,2}[推黄]了|来着|\b(?:cancel|called off|can['’]t make)/i;
const mood = /(?:有点|[好很真太超又]|非常|特别)(?:紧张|激动|开心|高兴|期待|兴奋|害怕|忐忑|担心|烦|累|怕|慌)[^]*$/;
// “会”, “该” and “决定” alone may also be a guess, advice or a resolution.
const outright = (modals: string[]) => modals.some(modal => !/^(?:[会该]|决定)$/.test(modal));
type Said = { date: string; title: string } | { day: string } | { occasion: string } | undefined;
// “明天下午我要去面试”, “我后天有个考试”: who, when and “要” come in any order, and the rest is what is planned. A word that
// is none of these leaves it out. The time of day is dropped: a plan has a day and a title.
function chinesePlan(clause: string, at: Date, zone: string): Said {
  // Same length, so the title can keep the characters it was written in.
  const read = simplified(clause);
  let rest = read;
  const dates: string[] = [];
  const modals: string[] = [];
  const next = () => {
    const date = spokenDate.exec(rest)?.[0];
    if (date) dates.push(date);
    const modal = date || outright(modals) ? undefined : words.modal.exec(rest)?.[0];
    if (modal) modals.push(modal);
    const time = date ?? modal ?? words.time.exec(rest)?.[0];
    if (time) return time;
    // After “要” comes what is planned, or still the time: “我要在周六去面试”.
    if (modals.length) return rest.startsWith('在') && spokenDate.test(rest.slice(1)) ? '在' : undefined;
    return (words.subject.exec(rest) ?? words.other.exec(rest))?.[0];
  };
  for (let found = next(); found; found = next()) rest = rest.slice(found.length).trimStart();
  const said = (title: string) =>
    clause
      .slice(clause.length - rest.length)
      .slice(rest.indexOf(title))
      .slice(0, title.length);
  const [expression, second] = dates;
  const what = rest.replace(mood, '').replace(/[了啦呀啊]{1,9}$/, '');
  const had = having.exec(what)?.[1];
  if (!expression) return had ? { occasion: said(had) } : undefined;
  if (second) return;
  // What has to be done today is mostly being done already: “今天要加班”. An appointment today is a plan.
  const today = /^今/.test(expression);
  const sure =
    outright(modals) && !(today && (atWork.test(rest) || !(plannedVerb.test(rest) || ownOccasion.test(rest))));
  const date = spokenDay(expression, at, zone, outright(modals));
  if (!date) return;
  if (!rest) return modals.length ? undefined : { day: date };
  if (noPlan.test(what) || grave.test(what)) return;
  if (sure) return { date, title: said(what) };
  // Today may be over already, and “我周三去上海了” is. Of a day that is surely ahead, “明天就考试了” is a plan.
  const ahead = /^[明后大下]|后$/.test(expression);
  const past = (ahead ? what : rest).replace(/^(?:约|订|定|买|报|请|有)了/, '');
  if (today || /[了没不别]|过(?![生年节])|的$/.test(past)) return;
  const title =
    had ??
    booked.exec(what)?.[1] ??
    birthday.exec(what)?.[1] ??
    (plannedVerb.test(what) || ownOccasion.test(what) ? what : '');
  return title ? { date, title: said(title) } : undefined;
}

const weekdayNames = `(?:${englishDays.join('|')})`;
export const monthNames = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const inDays = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const englishDate = new RegExp(
  `\\b(?:(?:the )?day after tomorrow|today|tonight|tomorrow|(?:next |this |on )?${weekdayNames}` +
    `|(?:on )?(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?) \\d{1,2}(?:st|nd|rd|th)?` +
    `|in (?:\\d{1,2}|${inDays.join('|')}) days)\\b`,
  'gi'
);
function englishDay(expression: string, at: Date, zone: string) {
  const today = localDate(at, zone);
  const text = expression.toLowerCase().replace(/^on (?!\w+day$)|^the /, '');
  if (text === 'tonight') return today;
  if (text === 'day after tomorrow') return shift(today, 2);
  const days = text.match(/^in (\w+) days$/)?.[1];
  if (days) return shift(today, /\d/.test(days) ? Number(days) : inDays.indexOf(days) + 1);
  const [, month, date] = text.match(/^([a-z]{3})[a-z]* (\d{1,2})/) ?? [];
  if (month) {
    const label = nearest(monthNames.indexOf(month) + 1, Number(date), today, [0, 1]);
    return label && label >= today ? label : undefined;
  }
  return resolveDate(/^\w+day$/.test(text) && text !== 'today' ? `on ${text}` : text, at, zone);
}
// The days an English text names, each with its words: “dentist on Friday”.
export const englishDaysIn = (text: string, at: Date, zone: string) =>
  [...text.matchAll(englishDate)].slice(0, 30).map(([said]) => ({ said, date: englishDay(said, at, zone) }));
const englishOccasion =
  '(?:interview|exam|test|quiz|midterm|final|finals|meeting|presentation|flight|train|concert|show|recital|performance|game|match|race|party|dinner|lunch|date|wedding|graduation|ceremony|birthday|class|lecture|workshop|conference|trip|deadline|event|audition|rehearsal|reunion)';
const englishTime =
  /^(?:(?:at|around|by) )?(?:\d{1,2}(?::\d\d)? ?(?:am|pm|o['’]clock)|(?:at|around|by) \d{1,2}(?::\d\d)?|(?:at )?(?:noon|midnight)|(?:early |late )?(?:in the )?(?:morning|afternoon|evening|night))(?= |$)/i;
const timeBefore = /(?: (?:at|around|by))? \d{1,2}(?::\d\d)? ?(?:am|pm)$/i;
const doing =
  '(?:flying|moving|meeting|visiting|leaving|travell?ing|starting|taking|giving|seeing|running|presenting|driving|graduating|interviewing|performing|playing|returning|heading|hosting|getting married)';
const notOwn = '(?!(?:no|not|her|his|their|your|our|the|an?|another|every|each|this|that|any|some) )';
const englishPlans = [
  /^(?:i|we)(?: am| are|['’]m|['’]re)?(?: (?:finally|also|just|actually|definitely|still))? (?:going to|gonna|planning to|plan to|will|have to|need to|must|holding|having|attending) (.{2,40})$/i,
  /^(?:i|we)['’]ll (.{2,40})$/i,
  new RegExp(`^(?:i|we)(?: am| are|['’]m|['’]re) (${doing}(?: .{2,40})?)$`, 'i'),
  new RegExp(`^(?:i|we)(?: have|['’]ve got) ((?:an?|my|our|the|two) (?:[a-z-]+ ){0,3}${englishOccasion}s?)$`, 'i'),
  /^(?:i|we) ((?:start|fly|leave|move|graduate|travel|return)(?: .{2,40})?)$/i,
  new RegExp(`^${notOwn}((?:my )?(?:[a-z-]+ ){0,2}${englishOccasion}) (?:is|are)$`, 'i'),
  new RegExp(`^${notOwn}((?:my )?(?:[a-z-]+ )?${englishOccasion})$`, 'i')
];
const noEnglishPlan =
  /\b(?:you|not|never|probably|hopefully|how|what|why)\b|n['’]t\b|^(?:be (?!in |at )|(?:feel|let|try|think|know|remember|admit|miss|sleep|rest|relax|bed|just|wake|check|see (?:how|if|what|whether|when))\b)/i;
function englishPlan(input: string, at: Date, zone: string): Said {
  const clause = input.replace(/\s+/g, ' ').replace(/^(?:(?:and|so|hey|oh|well|also|but) ){1,3}/i, '');
  const [found, second] = clause.matchAll(englishDate);
  if (!found || second) return;
  const before = clause.slice(0, found.index).trimEnd();
  let after = clause.slice(found.index + found[0].length).trimStart();
  for (let i = 0; i < 2; i++) after = after.replace(englishTime, '').trimStart();
  // “…on Friday and I'm nervous” ends before “and”. “…on Friday with Tom” goes on.
  after = after.replace(/^(?:and|but|so|because|which) [^]*$/i, '');
  if (before && after && !/^(?:with|in|at|for|to) /i.test(after)) return;
  if (/\b(?:until|till|since|before|after|from|by|every|each|last|past|about|for|than|not|and|or|to|of)$/i.test(before))
    return;
  const body = before ? before.replace(timeBefore, '') : after;
  const date = englishDay(found[0], at, zone);
  if (!body && date) return { day: date };
  const title = englishPlans.reduce<string | undefined>((known, plan) => known ?? plan.exec(body)?.[1], undefined);
  if (!title || !date || noEnglishPlan.test(title) || grave.test(title)) return;
  return { date, title: before && after ? `${title} ${after}` : title };
}

export type Upcoming = { id: string; title: string; date: string };
// Explicit, first-person, dated plans only. A change of date names an existing confirmed event.
export function eventProposals(input: string, at: Date, zone: string, upcoming: readonly Upcoming[] = []) {
  const text = input.normalize('NFKC').trim();
  const read = simplified(text);
  if (hypothetical.test(read) || excluded.test(read) || unreal.test(read)) return [];
  const result = new Map<string, EventProposal>();
  const off = calledOff.test(read);
  // “下周六，我要去看演唱会”: a date with a pause after it belongs to what follows. “我有个面试，在后天上午” is the other way round.
  let date = '';
  let waiting: string | undefined;
  // “他感冒刚好，周四要去比赛” goes on about him.
  let others = false;
  for (const { text: part, start } of spokenPieces(text)) {
    if (dictated.test(simplified(part))) break;
    const clause = date + part;
    date = '';
    const awaited = waiting;
    waiting = undefined;
    const plain = simplified(clause);
    const mine = /^(?:那|然后|不过|但是?|所以)?(?:我|咱)/.test(simplified(part));
    if (reported.test(plain) && !mine) others = true;
    else if (mine) others = false;
    if (others || /^\s*\?/.test(text.slice(start + part.length)) || /[吗么]$/.test(plain) || reported.test(plain))
      continue;
    const moved = plain.match(reschedule);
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
    if (off) continue;
    const said = /\p{Script=Han}/u.test(clause) ? chinesePlan(clause, at, zone) : englishPlan(clause, at, zone);
    if (!said) continue;
    if ('occasion' in said) waiting = said.occasion;
    else if ('day' in said && !awaited) date = clause.length > 20 ? '' : `${clause} `;
    else {
      const title = cleanTitle('day' in said ? awaited! : said.title)
        // “有个会” is a plan of one character, and “约了朋友打球” is one that was made.
        .replace(/^[会會课課]$/, short => (short === '会' || short === '會' ? '开会' : '上课'))
        .replace(/^([约約订訂定买買报報请請])了/, '$1');
      const day = 'day' in said ? said.day : said.date;
      if (title.length >= 2 && title.length <= 40 && !/^(?:你|我)/.test(title))
        result.set(`${day}/${title}`, { title, date: day });
    }
  }
  return [...result].map(([slot, proposal]) => ({ slot, proposal }));
}
