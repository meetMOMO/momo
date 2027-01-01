// MOMO-US-106: which days a question about the user's own plans asks for. Pure functions, like the rules in events.ts.
import { localDate, shiftDate, spokenDay } from './events.js';
import { simplified, withoutGaps } from './language.js';

// Calendar days, both included. Without an end, everything that is still to come.
export type Days = { from: string; to?: string };

const number = '(?:\\d{1,2}|[一二两三四五六七八九十]{1,3})';
const zhDay = new RegExp(
  `^(?:大后天|[今明后][天日晚早儿]|(?:这个?|本|下个?|下下个?)?周[一二三四五六日天]|${number}天(?:以|之)?后|(?:${number}月)?${number}[日号]|元旦节?|情人节|平安夜|圣诞节?)`
);
const zhWeek = /^(这个?|本|下下个?|下个?)?周(末)?/;
const zhMonth = /^(这个?|本|下个?)月/;
const zhSoon =
  /^(?:(?:这|最近|接下来|未来|后面|往后)的?(?:这?[几两]天|这?阵子|这?段时间)|最近|近期|近来|接下来|过几天)/;
const zhPart = /^(?:大?清早|一大早|早上|上午|中午|下午|傍晚|晚上|夜里|全天|一整天|整天|白天|[之以]?内|里)/;
// Who the clause talks to, and the words that only ask for an answer: “帮我看看”, “我忘了”.
const zhAddress = /^(?:momo|hi|hey|嘿|喂|那么|那|对了|话说|请问|请|麻烦你?|所以|然后)/;
const zhFrame =
  /^(?:(?:你|您)?(?:能不能|可不可以|可以|能|再|先|快)?(?:[帮给替跟和]我)?(?:看看|看一?下|查查|查一?下|说说|说一?下|讲讲|列一?下|念念|念一?下|想想|想一?下|(?:告诉|提醒)我?)(?:一下)?|(?:帮我|给我)(?:看|查|说|列)|我?(?:忘了|忘记了?|不记得了?|记不清了?|想知道|想问问?|想看看?))/;
const zhMe = /^(?:我们俩?|咱们俩?|我自己|我)/;
const zhAdverb = /^(?:一共|总共|到底|究竟|具体|好像|应该|大概|本来|原来|都|还|又|的时候)/;
const zhEnd = '(?:来着|啊|呀|呢|哦|哈|嘛|吗|么|吧|了|的|我(?:忘了|不记得了)?){0,4}$';
// “有什么安排”, “有没有事要办”, “有什么要去的地方”. What is on in town is not a plan of the user's, so 活动 needs 我.
const zhHave = new RegExp(
  `^有(没有|无)?(什么|哪些|哪几[个件]|几[个件]|多少)?(?:别的|其他的?|重要的?)?(?:(安排|计划|行程|日程)|(活动)|(?:事情?|约)|要[去做办见忙]的(?:地方|事情?|人)?)(?:要[做办忙去]|[没得][做办])?(没有|没|不)?${zhEnd}`
);
const zhList = new RegExp(`^的?(安排|行程|日程|计划)(?:都)?(是什么|是哪些|有哪些|有什么|有几[个件])?${zhEnd}`);
const zhDo = new RegExp(`^[要得](?:去)?[做干办忙去见](?:些|点)?(?:什么|哪里?儿?|谁|嘛)(?:事情?|地方|人)?${zhEnd}`);
const zhMade = new RegExp(`^(?:安排|计划|排|约|定|订)了(什么|哪些|哪些人|谁|几[个件]|人|事)(?:人|事情?)?${zhEnd}`);
const zhFree = new RegExp(`^(?:忙不忙|忙[吗么]|有空[吗么]|有没有空|空不空|有没有时间|有时间[吗么])${zhEnd}`);
// “明天几点开会来着”: 来着 asks for something that was said before.
const zhAgain = /^[要得]?(?:去|在|跟谁|和谁|约|见)?(?:几点|什么时候|哪里?儿?|谁|什么).{0,12}来着/;

type Found = { days: Days; exact: boolean };
function chineseDays(rest: string, at: Date, zone: string): (Found & { length: number }) | undefined {
  const today = localDate(at, zone);
  const [day] = zhDay.exec(rest) ?? [];
  if (day) {
    const date = spokenDay(day.replace(/^今早$/, '今天').replace(/(?<=这|本|下)个(?=周)/, ''), at, zone, true);
    return date ? { days: { from: date, to: date }, exact: true, length: day.length } : undefined;
  }
  const [soon] = zhSoon.exec(rest) ?? [];
  if (soon) return { days: { from: today }, exact: false, length: soon.length };
  const week = zhWeek.exec(rest);
  if (week && (week[1] || week[2])) {
    const ahead = week[1]?.startsWith('下下') ? 2 : week[1]?.startsWith('下') ? 1 : 0;
    return { days: weekDays(today, ahead, !!week[2]), exact: true, length: week[0].length };
  }
  const month = zhMonth.exec(rest);
  return month
    ? { days: monthDays(today, month[1]!.startsWith('下') ? 1 : 0), exact: true, length: month[0].length }
    : undefined;
}
// From Monday, and never from before today.
function weekDays(today: string, ahead: number, weekend: boolean): Days {
  const monday = shiftDate(today, ahead * 7 - ((new Date(today).getUTCDay() + 6) % 7));
  const from = weekend ? shiftDate(monday, 5) : monday;
  return { from: from < today ? today : from, to: shiftDate(monday, 6) };
}
function monthDays(today: string, ahead: number): Days {
  const [year, month] = today.split('-').map(Number) as [number, number];
  const first = (later: number) => new Date(Date.UTC(year, month - 1 + later, 1)).toISOString().slice(0, 10);
  return { from: ahead ? first(ahead) : today, to: shiftDate(first(ahead + 1), -1) };
}

// Nothing may be left over between the day and the question, so “你明天有安排吗” and “明天公司有什么安排” are not about
// the user. Each part is taken off the front once, so a long row of them stays cheap.
function chineseQuestion(clause: string, asked: boolean, at: Date, zone: string): Days | undefined {
  let rest = clause;
  let [me, framed, doubt] = [false, false, asked];
  let found: Found | undefined;
  const take = (part: RegExp) => {
    const length = part.exec(rest)?.[0].length ?? 0;
    rest = rest.slice(length);
    return length > 0;
  };
  for (let parts = 0; parts < 12; parts++) {
    if (take(zhAddress)) continue;
    if (take(zhFrame)) framed = true;
    else if (take(zhMe)) me = true;
    else if (take(/^是不是/)) doubt = true;
    else if (!take(zhAdverb) && !(found && take(zhPart))) {
      const days = found ? undefined : chineseDays(rest, at, zone);
      if (!days) break;
      found = days;
      rest = rest.slice(days.length);
    }
  }
  doubt ||= framed || /[吗么]|来着/.test(rest.slice(-6));
  const days = found?.days ?? { from: localDate(at, zone) };
  const have = zhHave.exec(rest);
  if (have && (found || (me && have[3])) && (!have[4] || me))
    return doubt || have[1] || have[2] || have[5] ? days : undefined;
  const list = zhList.exec(rest);
  if (list && (found || (me && list[1] !== '计划'))) return doubt || list[2] || rest.endsWith('呢') ? days : undefined;
  const made = zhMade.exec(rest);
  if (made && (found || me)) return doubt || !/^[人事]$/.test(made[1]!) ? days : undefined;
  // The next step of a recipe is no plan, so these need a day: “接下来要做什么”.
  if (!found?.exact) return me && found && zhFree.test(rest) ? days : undefined;
  if (zhDo.test(rest)) return me || framed || rest.includes('来着') ? days : undefined;
  if (zhFree.test(rest)) return me || rest.endsWith('我') ? days : undefined;
  return zhAgain.test(rest) ? days : undefined;
}

const enWeekday = '(?:mon|tues|wednes|thurs|fri|satur|sun)day';
const enWhen = new RegExp(
  `\\b(?:(?:on|for|over|in) )?(?:(?:the )?(day after tomorrow)|(today|tonight|tomorrow)(?: morning| afternoon| evening| night)?|(?:(on|this|next) )?(${enWeekday})(?: morning| afternoon| evening| night)?|(this|next|the) (week|weekend|month)|(?:the )?(?:next|coming) few days)\\b`
);
const enFrame =
  /^(?:(?:hey|hi|ok|okay|so|and|momo|please|again) |(?:can|could) you (?:please )?|(?:tell|remind|show) me (?:again )?|i (?:forgot|forget|can't remember) |do you (?:know|remember) )/;
const enAnything = '(?:anything|something|any (?:plans|appointments|events)|plans)';
const enOn = '(?: on| planned| scheduled| booked| going on| happening| coming up| lined up)';
// The ones that name plans need no day. “What do I have?” does.
const enPlans = new RegExp(
  `^(?:what(?:'s| is| are)? (?:on |in )?my (?:plans?|schedule|agenda|calendar|appointments)(?: like| look like| looking like)?|what does my (?:schedule|calendar|agenda) look like|what (?:plans|appointments) (?:do i have|have i got|have i made)|(?:do i have|have i got) (?:any )?(?:plans|appointments)|what (?:do i have|have i got)(?: planned| scheduled| coming up| lined up)|what have i (?:planned|scheduled)|what i(?:'ve| have) (?:got )?(?:planned|scheduled|coming up)|(?:do i have |have i got |is there )?anything coming up(?: for me)?|what's coming up for me|my (?:plans|schedule|agenda|calendar))$`
);
const enOnDay = new RegExp(
  `^(?:what(?: else)? (?:do i have|have i got|i have|i've got)${enOn}?(?: to do)?|what am i (?:doing|up to)|(?:do i have|have i got) ${enAnything}${enOn}?(?: to do)?|is there ${enAnything}${enOn}? for me|${enAnything}${enOn} for me|am i (?:free|busy|doing anything)|what does my (?:day|week|weekend|month) look like)$`
);
function englishQuestion(clause: string, at: Date, zone: string): Days | undefined {
  const today = localDate(at, zone);
  const when = enWhen.exec(clause);
  let rest = (when ? `${clause.slice(0, when.index)} ${clause.slice(when.index + when[0].length)}` : clause)
    .split(' ')
    .filter(Boolean)
    .join(' ');
  for (let parts = 0; parts < 6 && enFrame.test(rest); parts++) rest = rest.replace(enFrame, '');
  rest = rest.replace(/ (?:again|please|then|now)$/, '');
  if (!enPlans.test(rest) && !(when && enOnDay.test(rest))) return;
  if (!when) return { from: today };
  if (when[6]) {
    const ahead = when[5] === 'next' ? 1 : 0;
    return when[6] === 'month' ? monthDays(today, ahead) : weekDays(today, ahead, when[6] === 'weekend');
  }
  const near = when[1] ? 2 : when[2] ? Number(when[2] === 'tomorrow') : undefined;
  const date =
    near === undefined ? when[4] && spokenDay(`${when[3] ?? 'on'} ${when[4]}`, at, zone, true) : shiftDate(today, near);
  return date ? { from: date, to: date } : when[4] ? undefined : { from: today };
}

const clauses = (input: string) =>
  simplified(withoutGaps(input.normalize('NFKC').replace(/’/g, "'")))
    .toLowerCase()
    .replace(/听日/g, '明天')
    .replace(/礼拜|星期/g, '周')
    .replace(/有冇/g, '有没有')
    .replace(/[乜咩]嘢?|啥/g, '什么')
    .replace(/嘢/g, '事')
    .split(/([,。.!?;、~\n])/);

// “我明天有什么安排”, “what do I have on tomorrow?”. Undefined for everything that is not clearly about the user's own plans.
export function askedPlans(input: string, at: Date, zone: string): Days | undefined {
  const parts = clauses(input);
  for (let i = 0; i < parts.length && i < 40; i += 2) {
    const clause = parts[i]!.trim();
    if (!clause || clause.length > 80) continue;
    const days = chineseQuestion(clause, parts[i + 1] === '?', at, zone) ?? englishQuestion(clause, at, zone);
    if (days) return days;
  }
}

const mood = '(?:紧张|期待|激动|兴奋|担心|焦虑|害怕|发怵|慌|忐忑|睡不着)';
const zhFeels = new RegExp(
  `^(?:就?要?是?的?事?)?(?:真的|其实|还是|越想越|会不会|一直|好像)?(?:有点儿?|有些|好|很|太|超|超级|特别|非常|挺|可|最|更|又|就)?${mood}`
);
const zhFeelsFor = new RegExp(`^(?:真的)?(?:有点儿?|好|很|太|超|特别|非常|挺)?${mood}`);
const enFeels =
  /^(?:i'm|i am|im)?(?: (?:so|really|very|super|a bit|a little|kind of|getting))? ?(?:nervous|excited|anxious|worried|scared|stressed)(?: about| for)?$/;
// The day somebody is nervous or glad about: “明天好紧张”. What it is about was not said, so it may be the plan of that day.
export function dayAhead(input: string, at: Date, zone: string): string | undefined {
  const parts = clauses(input);
  for (let i = 0; i < parts.length && i < 40; i += 2) {
    const clause = parts[i]!.trim();
    if (!clause || clause.length > 80) continue;
    const when = enWhen.exec(clause);
    if (when) {
      const rest = `${clause.slice(0, when.index)}${clause.slice(when.index + when[0].length)}`.trim();
      if (enFeels.test(rest) && when[2] === 'tomorrow') return shiftDate(localDate(at, zone), 1);
      continue;
    }
    let rest = clause.replace(/^(?:我|一?想到|一?想起)+/, '');
    const first = zhFeelsFor.exec(rest)?.[0];
    if (first) rest = rest.slice(first.length);
    const found = chineseDays(rest, at, zone);
    if (!found?.days.to || found.days.from !== found.days.to) continue;
    rest = rest.slice(found.length).replace(zhPart, '').replace(/^我/, '');
    if (first ? /^(?:的|了|啊|呀)*$/.test(rest) : zhFeels.test(rest)) return found.days.from;
  }
}
