// MOMO-US-106: which days a question about the user's own plans asks for. Pure functions, like the rules in events.ts.
import { localDate, shiftDate, spokenDay, spokenNumber, untilTomorrow } from './events.js';
import { simplified, withoutGaps } from './language.js';

// Calendar days, both included. Without an end, everything that is still to come.
export type Days = { from: string; to?: string };

const number = '(?:\\d{1,2}|[一二两三四五六七八九十]{1,3})';
const zhDay = new RegExp(
  `^(?:大后天|[今明后](?:[天日晚早]|儿个?)|(?:这个?|本|下个?|下下个?)?周[一二三四五六日天]|${number}天(?:以|之)?后|(?:${number}月)?${number}[日号]|元旦节?|情人节|冬至|平安夜|圣诞节?)`
);
const zhWeek = /^(这个?|本|下下个?|下个?)?周(末)?/;
const zhMonth = /^(这个?|本|下个?)月/;
const zhSoon =
  /^(?:(?:这|最近|接下来|未来|后面|往后)的?(?:这?[几两]天|这?阵子|这?段时间)|最近|近期|近来|接下来|过几天)/;
const zhPart = /^(?:大?清早|一大早|早上|上午|中午|下午|傍晚|晚上|夜里|全天|一整天|整天|白天|[之以]?内|里)/;
// Who the clause talks to, and the words that only ask for an answer: “帮我看看”, “我忘了”.
const zhAddress = /^(?:momo|hi|hey|嘿|喂|那么|那|对了|话说|请问|请|麻烦你?|所以|然后)/;
const zhFrame =
  /^(?:(?:你|您)?(?:能不能|可不可以|可以|能|再|先|快)?(?:[帮给替跟和]我)?(?:看看|看一?[下看眼]|查查|查一?[下查]|说说|说一?[下说]|讲讲|讲一?[下讲]|列一?下|[捋理数]一?[捋理数下]|(?:过|数|念)一?遍|念念|念一?下|想想|想一?下|(?:告诉|提醒)我?)(?:一下)?|(?:帮我|给我)(?:看|查|说|列)|我?(?:忘了|忘记了?|不记得了?|记不清了?|想知道|想问问?|想看看?))/;
const zhMe = /^(?:我们俩?|咱们俩?|我自己|我这边|我)/;
const zhAdverb = /^(?:一共|总共|到底|究竟|具体|好像|应该|大概|本来|原来|都|还|又|的时候)/;
const zhEnd = '(?:来着|啊|呀|呢|哦|哈|嘛|吗|么|吧|了|的|我(?:忘了|不记得了)?){0,4}$';
// “有什么安排”, “有没有事要办”, “有什么要去的地方”. What is on in town is not a plan of the user's, so 活动 needs 我.
const zhHave = new RegExp(
  `^有(没有|无)?(什么|哪些|哪几[个件]|几[个件]|多少)?(?:别的|其他的?|重要的?|(?:约|定|说|安排)好了?的?)?(?:(安排|计划|行程|日程)|(活动)|(?:事情?|约)|要[去做办见忙]的(?:地方|事情?|人)?)(?:要[做办忙去]|[没得][做办])?(没有|没|不)?${zhEnd}`
);
const zhList = new RegExp(`^的?(安排|行程|日程|计划)(?:都)?(是什么|是哪些|有哪些|有什么|有几[个件])?${zhEnd}`);
const zhDo = new RegExp(
  `^[要得](?:去)?[做干办忙去见](?:些|点)?(?:什么|哪里?儿?|谁|嘛)(?:事情?|地方|人|旅[行游]|出差|去)?${zhEnd}`
);
const zhMade = new RegExp(
  `^(?:安排|计划|排|约|定|订|答应)了(什么|哪些|哪些人|谁|几[个件]|人|事)(?:人|事情?|要?(?:一起|一块儿?)?[去吃喝见看打逛玩].{0,4})?${zhEnd}`
);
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
  if (found && framed && /^的(?:事情?|活儿?)$/.test(rest)) return days;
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
  return whenDays(when, at, zone);
}
function whenDays(when: RegExpExecArray, at: Date, zone: string): Days | undefined {
  const today = localDate(at, zone);
  if (when[6]) {
    const ahead = when[5] === 'next' ? 1 : 0;
    return when[6] === 'month' ? monthDays(today, ahead) : weekDays(today, ahead, when[6] === 'weekend');
  }
  const next = untilTomorrow(at, zone);
  const near = when[1] ? 2 : when[2] ? (when[2] === 'tomorrow' ? next : 0) : undefined;
  const date =
    near === undefined ? when[4] && spokenDay(`${when[3] ?? 'on'} ${when[4]}`, at, zone, true) : shiftDate(today, near);
  return date ? { from: date, to: date } : when[4] ? undefined : { from: today };
}

const spoken = (text: string) =>
  simplified(text)
    .toLowerCase()
    .replace(/听日/g, '明天')
    .replace(/边(?:度|处)/g, '哪里')
    .replace(/礼拜|星期/g, '周')
    .replace(/有冇/g, '有没有')
    .replace(/[乜咩]嘢?|啥/g, '什么')
    .replace(/嘢/g, '事')
    .replace(/[系係]咪/g, '是不是')
    .replace(/咗/g, '了')
    .replace(/睇/g, '看')
    .replace(/唔/g, '不')
    .replace(/(?:剩下|余下)的?(?:日子|时间|几天)(?:里头?)?/g, '')
    .replace(/\b(what|when)s\b/g, "$1's")
    .replace(/ (?:or|because|cause|since) (?=(?:do|did|am|have|is|was|i|my|the) )/g, '; ');
const clauses = (text: string) => spoken(text).split(/([,。.!?;、~\n])/);

// “我明天有什么安排”, “what do I have on tomorrow?”. Undefined for everything that is not clearly about the user's own plans.
export function askedPlans(input: string, at: Date, zone: string): Days | undefined {
  const text = input.normalize('NFKC').replace(/’/g, "'");
  const joined = withoutGaps(text);
  // A space stands for a comma as well: “我周日有空吗 朋友叫我去爬山”. First as if it did not: “我 明天 有什么安排”.
  const apart = text.replace(/(?<=\p{Script=Han}) +(?=\p{Script=Han})/gu, ',');
  return plansAsked(clauses(joined), at, zone) ?? (apart === text ? undefined : plansAsked(clauses(apart), at, zone));
}
function plansAsked(parts: string[], at: Date, zone: string): Days | undefined {
  let day = '';
  for (let i = 0; i < parts.length && i < 40; i += 2) {
    const clause = parts[i]!.trim();
    if (!clause || clause.length > 80) continue;
    const asked = parts[i + 1] === '?';
    const days =
      (day && chineseQuestion(day + clause, asked, at, zone)) ||
      (chineseQuestion(clause, asked, at, zone) ?? englishQuestion(clause, at, zone));
    if (days) return days;
    // “下周三,我有事吗”: a day on its own belongs to what comes next.
    const named = /^[,、]?$/.test(parts[i + 1] ?? '') && clause.length < 12 ? chineseDays(clause, at, zone) : undefined;
    day = named && /^(?:呢|啊|呀|的时候)?$/.test(clause.slice(named.length).replace(zhPart, '')) ? clause : '';
  }
}

// “哎帮我看看周六那天我是不是已经答应别人了”. Nobody asks only in whole sentences such as the ones above. When a message names
// a day, speaks of what is on for the user and sounds like a question, it may be one. The model gets the plans of that day
// with the remark that they may not be meant, so a wrong guess does no harm.
const zhMoreDays =
  /^(?:今(?:儿个?|个)?(?=晚|早|天|$)|跨年|从?现在(?=到|开始|起)|(?:这个?|本|下个?|\d{1,2}|[一二三四五六七八九十]{1,2})?月(?:底|末|初|头)|(?:\d{1,2}|[一二三四五六七八九十]{1,2})月份?)/;
const enMoreDays =
  /\b(?:(tmrw?|tmw|2moro)|the (\d{1,2})(?:st|nd|rd|th)|(christmas eve|christmas|xmas|new year'?s eve|new year'?s?)|(january|february|march|april|may|june|july|august|september|october|november|december))\b/;
const enFeasts: [RegExp, string][] = [
  [/^(?:christmas|xmas).+eve/, '12-24'],
  [/^(?:christmas|xmas)/, '12-25'],
  [/eve$/, '12-31'],
  [/^new/, '01-01']
];
const enMonths = 'january february march april may june july august september october november december'.split(' ');
const onOrAfter = (today: string, day: string) => {
  const year = Number(today.slice(0, 4));
  const date = `${year}-${day}`;
  return date < today ? `${year + 1}-${day}` : date;
};
function monthOf(today: string, month: number): Days {
  const now = Number(today.slice(5, 7));
  return monthDays(today, (month - now + 12) % 12);
}
function moreChineseDays(rest: string, at: Date, zone: string): (Found & { length: number }) | undefined {
  const [named] = zhMoreDays.exec(rest) ?? [];
  if (!named) return;
  const today = localDate(at, zone);
  const found = (days: Days) => ({ days, exact: true, length: named.length });
  if (named.startsWith('今')) return found({ from: today, to: today });
  if (named.endsWith('现在')) return found({ from: today });
  if (named === '跨年') {
    const from = onOrAfter(today, '12-31');
    return found({ from, to: shiftDate(from, 1) });
  }
  const part = /月([底末初头])$/.exec(named)?.[1];
  const early = part === '初' || part === '头';
  const number = spokenNumber(named.replace(/月.?$/, ''));
  if (number && number > 12) return;
  // “月初” said on the 17th is the next one.
  const ahead = named.startsWith('下') || (early && !/^[这本]/.test(named)) ? 1 : 0;
  const month = number ? monthOf(today, number) : monthDays(today, ahead);
  if (early) return found({ from: month.from, to: shiftDate(month.from, 9) });
  return found(part ? { from: later(shiftDate(month.to!, -9), today), to: month.to } : month);
}
const later = (one: string, other: string) => (one > other ? one : other);
// Every day a clause names. “二十号到二十三号” and “the 22nd or 23rd” are one stretch.
function daysIn(clause: string, at: Date, zone: string): Days | undefined {
  let all: Days | undefined;
  let end = 0;
  // “23到25号”, “周二到四”
  clause = clause
    .replace(/(\d{1,2})(?=(?:到|至|-)\d{1,2}[日号])/g, '$1号')
    .replace(/(周[一二三四五六日天][到至-])(?=[一二三四五六日天])/g, '$1周');
  for (let i = 0; i < clause.length && i < 80; i++) {
    if (!/[大今明后这本下周元情冬平圣跨月从现最近接未往过\d一二两三四五六七八九十]/.test(clause[i]!)) continue;
    const rest = clause.slice(i);
    const found = chineseDays(rest, at, zone) ?? moreChineseDays(rest, at, zone);
    if (!found) continue;
    const joined = all && /^(?:[到至和跟或]|还是|[-~])$/.test(clause.slice(end, i).trim());
    if (all && !joined) break;
    // “下周二到周四”: the second is counted from the first.
    const to = found.days.to;
    all = all ? { from: all.from, to: to && to < all.from ? shiftDate(to, 7) : to } : found.days;
    i += found.length - 1;
    end = i + 1;
    // “元旦三天”, “圣诞那几天”
    const [, many] =
      /^(?:节?假?期?|节?[这那])([两二三四五六七几]|\d)天(?!后|之后|以后|前)/.exec(clause.slice(end)) ?? [];
    if (many && all.from === all.to) all.to = shiftDate(all.from, (many === '几' ? 3 : (spokenNumber(many) ?? 1)) - 1);
    // “月底之前”
    if (all.to && /^[之以]?前/.test(clause.slice(end))) return { from: localDate(at, zone), to: all.to };
  }
  return all ?? englishDays(clause, at, zone);
}
function englishDays(clause: string, at: Date, zone: string): Days | undefined {
  const today = localDate(at, zone);
  const when = enWhen.exec(clause);
  if (when) return whenDays(when, at, zone);
  const [, tomorrow, date, feast, month] = enMoreDays.exec(clause) ?? [];
  const one = (day?: string) => (day ? { from: day, to: day } : undefined);
  if (tomorrow) return one(shiftDate(today, 1));
  if (feast) {
    const day = onOrAfter(today, enFeasts.find(([name]) => name.test(feast))![1]);
    return /\b(?:before|until|till)\b/.test(clause) ? { from: today, to: day } : one(day);
  }
  if (month) return monthOf(today, enMonths.indexOf(month) + 1);
  const mine = /\bmy (day|week|weekend|month)\b/.exec(clause)?.[1];
  if (mine === 'day') return one(today);
  if (mine) return mine === 'month' ? monthDays(today, 0) : weekDays(today, 0, mine === 'weekend');
  if (!date) return /\bcoming up\b/.test(clause) ? { from: today } : undefined;
  const first = one(spokenDay(`${Number(date)}号`, at, zone, true));
  const last = /^ (?:or|and|to|through|-) (?:the )?(\d{1,2})(?:st|nd|rd|th)\b/.exec(
    clause.slice(clause.search(/\d/)).replace(/^\d+[a-z]+/, '')
  )?.[1];
  const to = last && spokenDay(`${Number(last)}号`, at, zone, true);
  return first && to && to > first.from ? { from: first.from, to } : first;
}

// “后天我还有什么”, “就这两件事吧” and “练车几点来着” name no plan. “这周有什么新歌” asks for something else.
const zhOwn =
  /有(?:些|点|个|的)?什么(?=$|来着|[呀啊呢的吗了])|[几一两]件事|几点(?:的|开始|去|到|见|集合)?来着|排[了着]?什么|安排|按排|行程|日程|计划|档期|有[^没,]{0,5}事|(?:没|冇)[^,]{0,3}事|有东西|[约排定订](?:了|好|过|人|着)|答应|得闲|闲不闲|闲[吗么着]|有空|没空|空[着不的]|占|满[不吗了]|忙不忙|忙[吗么]|撞[期车]|有(?:没有|什么)?(?:事|约)|(?:要|得|打算|本来|准备)[^,]{0,4}[干做办忙](?:些|点)?(?:什么|嘛)(?=$|来着|[呀啊呢的吗了]|事)/;
const zhAsks =
  /[吗么]|没(?:有)?[呀啊呢的]{0,2}$|吧$|什么|哪|几[个件]|谁|来着|有没有|有没得|是不是|[忙空闲满]不[忙空闲满]|得不得|[^不]不$|未$|帮我(?:再|先)?[看查翻念报]|[看查翻念报]一?[下眼]|忘了|^(?:查|报)|我(?:这边|自己)?的(?:行程|日程|安排)$/;
const zhFrames =
  /(?:你|您)(?:能不能|可不可以|可以|能|先|快|再|就)?(?:[帮给替跟和]我|[看瞧瞅查翻念讲报]|说(?!我)|还?记得|知道)|(?:我[跟和对]|告诉过?)(?:你|您)(?:[说讲提]过?)?/g;
const zhSomebody =
  /(?<!我[和跟同与][^,]{0,4})(?:[他她它]|人家|大家|对象|[妈爸爹娘爷奶婆公姥姐哥弟妹叔姨舅姑嫂]|男友|女友|朋友|室友|舍友|闺蜜|同事|同学|领导|老板|老细|老师|客户|公司|学校|孩子|闺女|女儿|儿子|医生|师傅)/;
// To make a plan, to be told what to do, what would be if, and what somebody said.
const zhNotAsked =
  /帮我[^,]{0,4}(?:安排|排|做|写|定|订|约|制定|规划|想个)|怎么|推荐|该[做干]|好玩|好看|[好才]呢?$|要是|如果|假如|万一|一般|问我|说(?:我|明|今|后|周)|(?:什么|谁)[^,]{0,6}[都也][没不别]|一个?[^,]{0,6}(?:计划|行程)|写|[做干]什么(?:菜|好)/;
const enOwn =
  /\bwhat(?:'s| is| are| do i| have i| am i| did i| i)\b.*\b(?:my|i|me)\b|\b(?:do|did|have|am|is there|are there|anything|any)\b.*\b(?:i|me|my)\b|\bis\b.*\b(?:me|my)\b|\banything (?:on|planned|booked|scheduled|going on|coming up)\b|\b(?:remind me|run me through|tell me|show me|walk me through|check)\b/;
const enOwnPlan =
  /\b(?:on|free|busy|booked|packed|full|planned|plans|plan|promised?|scheduled?|calendar|agenda|plate|coming up|up to|looking|lined up|have|got|doing|going on|commitments?|told you|through)\b/;
const enNotAsked =
  /\b(?:your?|she|he|they|his|her|their|should (?:i|we)|good|best|if|(?:make|write|create|build) (?:me|us|a|an|my|the)|weather|recommend|suggest|ideas?|dont|don't|have to|need to)\b/;
export function mayAskPlans(input: string, at: Date, zone: string): Days | undefined {
  const text = input
    .normalize('NFKC')
    .replace(/’/g, "'")
    .replace(/[“"「『][^“”"「」『』]{0,80}[”"」』]/g, '“')
    .replace(/(?<=\p{Script=Han}) +(?=\p{Script=Han})/gu, ',');
  for (const piece of spoken(text)
    .split(/[。.!;\n]/)
    .slice(0, 20)) {
    const parts = piece
      .split(/([,?、])/)
      .slice(0, 40)
      .map(part => part.trim());
    for (let i = 0; i < parts.length; i += 2) {
      const clause = parts[i]!.slice(0, 80);
      if (!clause || !(asksOfOwn(clause, parts[i + 1] === '?') || asksInEnglish(clause))) continue;
      const days =
        daysIn(clause, at, zone) ?? daysIn(parts[i - 2] ?? '', at, zone) ?? daysIn(parts[i + 2] ?? '', at, zone);
      if (days) return days;
    }
  }
}
function asksOfOwn(clause: string, asked: boolean) {
  const own = clause.replace(zhFrames, '').replace(/momo/g, '');
  const cue = zhOwn.exec(own);
  return (
    !!cue &&
    // “有空吗” without 我 asks Momo, and “满不满” a shop.
    (!/[满占闲空忙]/.test(cue[0]) || own.includes('我')) &&
    (asked || zhAsks.test(clause)) &&
    !/[你您]/.test(own) &&
    !zhSomebody.test(own.slice(0, cue.index)) &&
    !zhNotAsked.test(clause)
  );
}
const asksInEnglish = (clause: string) =>
  !/\p{Script=Han}/u.test(clause) && enOwn.test(clause) && enOwnPlan.test(clause) && !enNotAsked.test(clause);

const mood = '(?:紧张|期待|激动|兴奋|担心|焦虑|害怕|发怵|慌|忐忑|睡不着)';
const zhFeels = new RegExp(
  `^(?:就?要?是?的?事?)?(?:真的|其实|还是|越想越|会不会|一直|好像)?(?:有点儿?|有些|好|很|太|超|超级|特别|非常|挺|可|最|更|又|就)?${mood}`
);
const zhFeelsFor = new RegExp(`^(?:真的)?(?:有点儿?|好|很|太|超|特别|非常|挺)?${mood}`);
const enFeels =
  /^(?:i'm|i am|im)?(?: (?:so|really|very|super|a bit|a little|kind of|getting))? ?(?:nervous|excited|anxious|worried|scared|stressed)(?: about| for)?$/;
// The day somebody is nervous or glad about: “明天好紧张”. What it is about was not said, so it may be the plan of that day.
export function dayAhead(input: string, at: Date, zone: string): string | undefined {
  const parts = clauses(withoutGaps(input.normalize('NFKC').replace(/’/g, "'")));
  for (let i = 0; i < parts.length && i < 40; i += 2) {
    const clause = parts[i]!.trim();
    if (!clause || clause.length > 80) continue;
    const when = enWhen.exec(clause);
    if (when) {
      const rest = `${clause.slice(0, when.index)}${clause.slice(when.index + when[0].length)}`.trim();
      if (enFeels.test(rest) && when[2] === 'tomorrow') return shiftDate(localDate(at, zone), untilTomorrow(at, zone));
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
