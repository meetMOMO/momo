import type { RelationType } from '@meetmomo/momo-contract';
import { cleanTitle, excluded, localDate, overlaps, resolveDate, valid } from './events.js';
import type { ReplyLanguage } from './language.js';
import { noteProblem } from './notes.js';
import { personLabelAllowed, relationCues, relationEn, relationZh } from './understanding.js';

// MOMO-US-119: “说错了，是下周日不是下周六” changes the thing that was saved wrongly, once the user has seen the old and the
// new value and agreed. Pure functions: no database, no network. A message changes nothing unless it points at one saved
// thing, by its words, its name or its date.
export type Saved =
  | { kind: 'event'; id: string; title: string; date: string }
  | { kind: 'person'; id: string; name: string | null; aliases: readonly string[]; relation: RelationType }
  | { kind: 'note'; id: string; text: string };
export type AmendField = 'date' | 'title' | 'relation' | 'name' | 'text';
export type Change = { target: { kind: Saved['kind']; id: string }; field: AmendField; before: string; after: string };
export type Amendment =
  | { kind: 'change'; change: Change }
  // More than one could be meant. Nothing changes before the user says which.
  | { kind: 'which'; changes: Change[] }
  // What it would become is never kept, so the saved thing waits for the user instead.
  | { kind: 'sensitive'; target: Change['target']; before: string };
// How many things a question may name.
const most = 5;

// Somebody else's words or slip, a guess, a question or a joke is not a correction. Neither is something that changed: that has a
// past, and its own ways in (“改到…”, “搬到…”).
const notMine =
  /[?？]|是不是|[吗么嘛]$|来着|如果|假如|要是|万一|假设|也许|可能|好像|似乎|不确定|以为|本来|原本|开玩笑|逗你|骗你|哈哈|(?:他|她|他们|她们|朋友|同事|同学|室友|老师|老板|妈妈?|爸爸?|别人|人家|书上|网上|新闻)(?:也|就|又|还|刚才|之前)?(?:说|讲|告诉|记错|写错|搞错|弄错|以为)|(?:^|[,，。;；\s])[^我你您刚前次天时先瞎胡再听来都,，。;；\s]{1,4}(?:刚|跟我|和我|也|还)?(?:说|告诉我)(?![错的成是过了])|\b(?:if|maybe|perhaps|might|not sure|just kidding|joking|(?:he|she|they|(?:my )?(?:friend|mom|dad|boss|teacher|sister|brother)) (?:said|says|thought|told|got|was wrong))\b/i;
const changed =
  /现在|如今|目前|最近|不再|已经不|改到|改期|推迟|延期|提前|挪到|改成|改叫|换成|换到|搬[到去来走]|跳槽|辞职|离职|分手|离婚|(?:以后|从今|今后)|下个月开始|\b(?:now|no longer|any ?more|moved|used to|from now on|changed|rescheduled|postponed)\b/i;
const slip =
  /(?:说|讲|记|写|打|搞|弄|看|算)错(?:了|啦|字)?|错字|口误|更正|纠正|记岔|(?:弄|搞|记)混|(?:打|写|说|记)反|瞎说|(?:说|讲|记|写)得?不对|(?:日期|时间|日子|名字)(?:是)?(?:不对|错)|^不对|^不是(?=[,，\s])|\b(?:i misspoke|i mistyped|typo|my mistake|correction|spell?(?:ed|t) .{1,20} wrong|mix(?:ed)? .{1,12} up|backwards|by mistake|shouldn['’]t have|got (?:it|that|this) wrong|(?:that|this)(?:['’]s| is) (?:wrong|not right)|you['’]ve got .{1,40} (?:wrong|down as)|wrong)\b/i;

// “刚才说错了，”, “不对不对，”: what comes before the correction itself.
const opening =
  /^(?:[^,，。!！]{0,8}(?:说|讲|记|写|打|搞|弄)错(?:了|啦|字)?|不对(?:不对)*|口误|更正一下|纠正一下|(?:sorry|oops|no|wait)?[,.!]? ?(?:i misspoke|i mistyped|typo|my mistake|correction))[,，.。:：!！\s]*/i;

const digits: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
const number = (text: string) => {
  if (/^\d+$/.test(text)) return Number(text);
  const [, tens, ones] = text.match(/^([一二三])?十([一二三四五六七八九])?$/) ?? [];
  if (text.includes('十')) return (tens ? digits[tens]! : 1) * 10 + (ones ? digits[ones]! : 0);
  return digits[text];
};
const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const day = 86_400_000;
const pad = (n: number | string) => String(n).padStart(2, '0');
const dateWord = new RegExp(
  [
    '大后天|后天|明天|今天',
    '(?:这|本|下下|下)个?(?:周|星期|礼拜)[一二三四五六日天]',
    '(?:周|星期|礼拜)[一二三四五六日天]',
    '\\d{4}(?:年|-)\\d{1,2}(?:月|-)\\d{1,2}[日号]?',
    '(?:\\d{1,2}|十[一二]?|[一二三四五六七八九])月(?:\\d{1,2}|[一二三]?十[一二三四五六七八九]?|[一二三四五六七八九])[日号]?',
    '(?:\\d{1,2}|[一二三]?十[一二三四五六七八九]?|[一二三四五六七八九])[日号](?!楼|线|门|院|店|馆|桌|房)',
    '(?<=不是)\\d{1,2}(?=$|[^\\d.点:岁个年月日号])',
    '(?<=是|不是)(?:1[0-2]|0?[1-9])[./](?:3[01]|[12]\\d|0?[1-9])(?=$|[^\\d.%\\p{L}])',
    `\\b(?:(?:next|this|on) )?(?:${weekdays.join('|')})\\b`,
    `\\b(?:${months.join('|')})[a-z]*\\.? \\d{1,2}(?:st|nd|rd|th)?\\b`,
    '\\b(?:the )?\\d{1,2}(?:st|nd|rd|th)\\b',
    '\\b(?:today|tomorrow)\\b'
  ].join('|'),
  'giu'
);
// What a date in a correction means for a plan. “17号” is in the plan's own month and “周日” in its own week. What names a
// week or a month is read from the day it is said, like anywhere else.
function dateFor(word: string, planned: string, at: Date, zone: string) {
  const text = word.toLowerCase().replace(/^the |^on /, '');
  const [year, month] = planned.split('-') as [string, string];
  const bare =
    text.match(/^([\d一二三四五六七八九十]{1,3})[日号]$/)?.[1] ??
    text.match(/^\d{1,2}$/)?.[0] ??
    text.match(/^(\d{1,2})(?:st|nd|rd|th)$/)?.[1];
  let date: string | undefined;
  if (bare !== undefined) date = `${year}-${month}-${pad(number(bare) ?? 0)}`;
  const weekday = text.match(/^(?:周|星期|礼拜)([一二三四五六日天])$/)?.[1] ?? weekdays.find(name => name === text);
  if (weekday) {
    const to = weekdays.includes(weekday)
      ? weekdays.indexOf(weekday)
      : '日一二三四五六'.indexOf(weekday === '天' ? '日' : weekday);
    const from = new Date(planned).getUTCDay();
    date = new Date(Date.parse(planned) + (((to + 6) % 7) - ((from + 6) % 7)) * day).toISOString().slice(0, 10);
  }
  const zh = text.match(
    /^(?:(\d{4})(?:年|-))?([\d一二三四五六七八九十]{1,2})(?:月|[-./])([\d一二三四五六七八九十]{1,3})[日号]?$/
  );
  const en = text.match(/^([a-z]{3})[a-z]*\.? (\d{1,2})/);
  if (zh) date = `${zh[1] ?? year}-${pad(number(zh[2]!) ?? 0)}-${pad(number(zh[3]!) ?? 0)}`;
  else if (en && months.includes(en[1]!)) date = `${year}-${pad(months.indexOf(en[1]!) + 1)}-${pad(en[2]!)}`;
  if (date) return valid(date) ? date : undefined;
  return resolveDate(text, at, zone);
}

// The two halves of a correction: what it says it is not, and what it says it is.
type Part = { said: string; not: boolean; subject: string; word: boolean };
const particles = /(?:才对|才是|来的|这个|那个|[啦啊呀哈哦喔吧呢了的嘛耶噢呗\s])+$/;
const noun = (text: string) =>
  text
    .replace(/^(?:之前|刚才|上次|前面)?(?:说的?|写的?|记的?)(?=[^错对])/, '')
    .replace(/^(?:我们?的?|在|去|到|叫|住在|一直|the |my |a |an |on |in |at |to )+/i, '')
    .replace(particles, '')
    .replace(/[“”「」『』"]|(?<![a-z])'|'(?![a-z])/gi, '')
    .trim();
const notWord =
  /(?:并|才|又|都)?(?:不是|不叫|不在|不去|不喝|不吃)|没说过?|哪是|哪来的|(?:记|写|说|弄|搞|打)成了?|\b(?:(?:dunno|don['’]t know) why i (?:said|wrote|put)|it['’]?s not|is not|isn['’]t|wasn['’]t|was not|not|never said|never)\b/i;
// “长笛不对，我吹的是双簧管”, “绍兴是我瞎说的”: the wrong words come first.
const wrongFirst =
  /^(.{2,16}?)(?:是(?:我|你)?(?:之前|刚才)?(?:瞎说|(?:说|记|写|算|搞|弄|打|看)[错混])(?:人|了|的)*|是错的|(?<!是)不对)$/;
const isWord =
  /(?<=[a-z])['’]s(?= (?:actually )?(?:my|a|an|the) )|(?<![还可但总只于要老不也])(?:应该是|应当是|其实是|而是|就是|是|叫|读|在|去)|\b(?:it['’]?s|that['’]s|is|are|was|but|called|named|meant|at|on|to|in)\b/i;
function parts(text: string): Part[] {
  const clauses = text
    // “是下周日不是下周六” has no pause between its halves.
    .replace(/(?<=[^,，。;；!！\s])(?=(?:并|才|而)?不是|不叫|而是|哪来的)/g, ',')
    .replace(/(不是[^,，。;；!！\s]{1,20}?)(?=(?:应该|其实)?是(?!的))/g, '$1,')
    .replace(/\b(?=not (?:my|the|a|an|at|on|in|to)\b)/gi, ',')
    .replace(/\bi said (.{1,30}?),? (?:but|and) i meant\b/gi, 'not $1, it is')
    .replace(
      /(?<!\b(?:is|was|are|am|do|does|did|should|could|would|will|or|and|but|sorry|no|why|it['’]s))(?<=\w) +(?=not )/gi,
      ', '
    )
    .split(/[,，。;；!！\n]|(?<=[a-z])\.(?:\s|$)|\s+(?=[\p{Script=Han}])/iu);
  return clauses.flatMap((clause): Part[] => {
    const line = clause.trim();
    const first = noun(wrongFirst.exec(line)?.[1] ?? '');
    if (first && !/日期|时间|日子|名字|^(?:我|你|你说|我说|这|那)$/.test(first))
      return [{ said: first, not: true, subject: '', word: true }];
    const no = notWord.exec(line);
    if (no) {
      const said = noun(line.slice(no.index + no[0].length));
      return said ? [{ said, not: true, subject: line.slice(0, no.index), word: true }] : [];
    }
    const yes = isWord.exec(line);
    const said = yes ? noun(line.slice(yes.index + yes[0].length)) : noun(line);
    return said && !(slip.test(line) && !yes) && !/^(?:no|sorry|对|嗯|哎|哦|啊)$/i.test(said)
      ? [{ said, not: false, subject: yes ? line.slice(0, yes.index) : '', word: !!yes }]
      : [];
  });
}

const relationOrder = ['ex', 'relative'] as const;
const inLaw = /\bin[- ]law\b/i;
function relationOf(phrase: string): RelationType | undefined {
  if ([...phrase].length > 12 && !/[a-z]/i.test(phrase)) return;
  if (inLaw.test(phrase)) return 'relative';
  if (/\b(?:step|half)[- ]?(?:brother|sister)\b/i.test(phrase)) return 'sibling';
  return (
    relationOrder.find(type => relationCues[type].test(phrase)) ??
    (Object.keys(relationCues) as RelationType[]).find(type => relationCues[type].test(phrase))
  );
}
const labels = (person: Extract<Saved, { kind: 'person' }>) =>
  [person.name, ...person.aliases].filter((label): label is string => !!label && [...label].length >= 2);
const savedText = (item: Exclude<Saved, { kind: 'person' }>) => (item.kind === 'note' ? item.text : item.title);
const amounts = /(?:[上下中]午|早上|晚上)?(?:\d+|[零一二两三四五六七八九十百]+)(?<unit>[岁楼层点个位只年周天块元斤])/;
const holds = (text: string, words: string) => text.toLowerCase().includes(words.toLowerCase());
// Puts the new words where the wrong ones stood. “是小三岁不是五岁” repeats the 小 before them, and “almond milk” for “oat”
// the milk after them, so what stands there already is not said twice.
const swap = (text: string, from: string, to: string) => {
  const at = text.toLowerCase().indexOf(from.toLowerCase());
  const [before, after] = [text.slice(0, at), text.slice(at + from.length)];
  let [start, end] = [0, to.length];
  for (let n = Math.min(to.length - 1, before.length); n > 0 && !start; n--)
    if (before.endsWith(to.slice(0, n))) start = n;
  for (let n = Math.min(end - start - 1, after.length); n > 0 && end === to.length; n--)
    if (after.toLowerCase().startsWith(to.slice(-n).toLowerCase())) end -= n;
  return before + to.slice(start, end) + after;
};
// “打错字了，老家是嘉兴” denies nothing. It has the shape of what was saved, “我老家在绍兴”, with another end.
const link = '(?:是|在读|在|叫|读|上|喝|吃| is | are | at | in )';
const week = /(?:周|星期|礼拜)[一二三四五六日天]/g;
function reshaped(text: string, { subject, said }: Part) {
  const about = noun(subject).replace(/(?:一直|从来|应该|其实|明明|都|就)+$/, '');
  if ([...about].length < 2 || !holds(text, about)) return;
  const [now] = said.match(week) ?? [];
  const then = text.match(week) ?? [];
  if (now) return then.length === 1 && then[0] !== now ? text.replace(then[0], now) : undefined;
  const from = text.toLowerCase().indexOf(about.toLowerCase()) + about.length;
  const end = text.slice(from).match(new RegExp(`^(.{0,3}?${link})([^,，。;；]{1,20})$`, 'i'));
  if (!end || holds(end[2]!, said)) return;
  // “地下二层B区” and “C区”: only the last part is another one.
  const kept = end[2]!.at(-1) === said.at(-1) ? end[2]!.slice(0, -said.length) : '';
  return text.slice(0, from) + end[1]! + kept + said;
}

// What a correction says around its values.
const aside =
  /(?:刚才|之前|上次|那天|刚刚|前面)|我|你|(?:说|讲|记|写|打|搞|弄|看|算)错(?:了|啦|字)?|口误|更正一下|纠正一下|不对|应该|应当|其实|日期|日子|时间|那个|才对|[是在哦哈啊呀啦了的]|\b(?:btw|earlier|had|sorry|oops|no|wait|i misspoke|i mistyped|typo|my mistake|correction|wrong (?:day|date)|got the date wrong|i|got|the|date|wrong|it['’]?s|it is|on|actually|should be|meant|said|is|was)\b/gi;
function dates(text: string, plans: Extract<Saved, { kind: 'event' }>[], slipped: boolean, at: Date, zone: string) {
  // “不是下周六”, and “15号不对”, deny a date. The others give one.
  const words = [...text.matchAll(dateWord)].map(match => ({
    word: match[0],
    not:
      /(?:不是|不在|不该是|哪是|哪来的|(?:记|写|说|弄)成了?|\bnot(?: on)?|n['’]t|down (?:as|for))\s*(?:the )?$/i.test(
        text.slice(0, match.index)
      ) || /^(?:是)?我?(?:不对|错的|(?:写|记|说|看|弄|搞|打)[错混])/.test(text.slice(match.index + match[0].length))
  }));
  const [given, ...others] = words.filter(({ not }) => !not);
  const denied = words.filter(({ not }) => not);
  if (!given || others.some(({ word }) => word !== given.word) || !(denied.length || slipped)) return [];
  // What is left once the dates are taken out may name the plan.
  const rest = text.replace(dateWord, ' ');
  const named = plans.filter(({ title }) => overlaps(title, rest) || overlaps(rest, title));
  // “说错了，是下周日” says nothing else. “老师今天把答案讲错了” is about something else.
  if (!denied.length && !named.length && [...rest.replace(aside, '').replace(/[^\p{L}]/gu, '')].length > 0) return [];
  return (named.length ? named : plans).flatMap((plan): Change[] => {
    if (denied.length && !denied.some(({ word }) => dateFor(word, plan.date, at, zone) === plan.date)) return [];
    const date = dateFor(given.word, plan.date, at, zone);
    if (!date || date === plan.date || date < localDate(at, zone)) return [];
    return [{ target: { kind: 'event', id: plan.id }, field: 'date', before: plan.date, after: date }];
  });
}

// Whether a message can correct something at all, before anything saved is read for it.
export function mayAmend(input: string) {
  const text = input.normalize('NFKC').trim();
  if (text.length < 4 || text.length > 200 || notMine.test(text) || changed.test(text)) return false;
  return slip.test(text) || parts(text).some(part => part.not);
}
export function amendment(
  input: string,
  saved: readonly Saved[],
  at: Date,
  zone: string | null
): Amendment | undefined {
  if (!mayAmend(input)) return;
  const text = input.normalize('NFKC').trim();
  const slipped = slip.test(text);
  const plain = text.replace(opening, '');
  const said = parts(plain);
  const denied = said.filter(part => part.not);
  // What follows “是” comes before a clause that only might be the new value.
  const given = said.filter(part => !part.not).sort((a, b) => Number(b.word) - Number(a.word));
  if (!denied.length && !slipped) return;
  const settle = (changes: Change[]): Amendment | undefined => {
    const unique = changes.filter((c, i) => changes.findIndex(d => d.target.id === c.target.id) === i);
    if (unique.length > 1) return { kind: 'which', changes: unique.slice(0, most) };
    const [change] = unique;
    if (!change) return;
    const problem =
      change.field === 'text'
        ? noteProblem(change.after)
        : change.field === 'title' && excluded.test(change.after)
          ? 'sensitive'
          : undefined;
    if (problem === 'sensitive') return { kind: 'sensitive', target: change.target, before: change.before };
    return problem ? undefined : { kind: 'change', change };
  };
  const events = saved.filter(item => item.kind === 'event');
  if (zone && new RegExp(dateWord.source, 'iu').test(text)) {
    const moved = settle(dates(text, events, slipped, at, zone));
    if (moved) return moved;
  }
  // “小林是我同事，不是同学”: a person by name, or the only one with the relation that is denied.
  const people = saved.filter(item => item.kind === 'person');
  const mentioned = people.filter(person => labels(person).some(label => holds(plain, label)));
  const relation = given.map(({ said }) => relationOf(said)).find(Boolean);
  if (relation) {
    const wrong = denied.map(({ said }) => relationOf(said)).filter(Boolean);
    const candidates = (mentioned.length ? mentioned : people).filter(person =>
      wrong.length ? wrong.includes(person.relation) : mentioned.length > 0 && slipped
    );
    const found = settle(
      candidates
        .filter(person => person.relation !== relation)
        .map(({ id, relation: before }) => ({
          ...{ target: { kind: 'person', id }, field: 'relation' as const },
          ...{ before, after: relation }
        }))
    );
    if (found) return found;
  }
  // “名字写错了，是林月”: a name as long as a saved one that begins the same way and differs in a letter or two.
  if (slipped && !denied.length && /名字|姓名|叫|\b(?:name|spell)/i.test(text)) {
    const close = (said: string, name: string) => {
      const other = /[a-z]/i.test(name) ? (said.split(/\s/)[0] ?? '') : said;
      const different = [...other].filter((letter, i) => letter !== name[i]).length;
      return other.length === name.length && other[0] === name[0] && different > 0 && different <= 2
        ? other
        : undefined;
    };
    const found = settle(
      people.flatMap((person): Change[] => {
        const before = person.name;
        const after = before && given.flatMap(({ said, word }) => (word && close(said, before)) || [])[0];
        return before && after && personLabelAllowed(after)
          ? [{ target: { kind: 'person', id: person.id }, field: 'name', before, after }]
          : [];
      })
    );
    if (found) return found;
  }
  // “不是河边，是公园”: the denied words stand in what was saved, and the new ones take their place.
  for (const { said: wrong } of denied) {
    let right = given.map(({ said }) => said).find(words => words !== wrong && [...words].length <= 20);
    let from = wrong;
    // “七岁是我算错的，它今年九岁”: only the number is different.
    const amount = wrong.match(amounts);
    const other =
      right &&
      amount &&
      right.match(new RegExp(`${amounts.source.replace(/\(\?<unit>.*$/, '')}${amount.groups!.unit}`));
    if (amount && other) [from, right] = [amount[0], other[0]];
    // “我爸穿43的，42是我记错了”, “81号柜子，不是18”.
    const [only, ...more] = right?.match(/\d+/g) ?? [];
    if (/^\d+$/.test(wrong) && only && !more.length) right = only;
    if (!right || [...wrong].length < 2 || /^(?:你|我|他|她|这|那|你|i|you|it)\b/i.test(right)) continue;
    const changes: Change[] = [];
    for (const item of saved) {
      // “小鹿是我女儿的搭档，之前说成同学了” is about 小鹿, not about whatever else has the word 同学.
      if (
        mentioned.length &&
        item.kind !== 'person' &&
        !mentioned.some(p => labels(p).some(l => holds(savedText(item), l)))
      )
        continue;
      const target = { kind: item.kind, id: item.id };
      if (item.kind === 'person') {
        if (labels(item).includes(wrong) && personLabelAllowed(right) && [...right].length <= 8)
          changes.push({ target, field: 'name', before: wrong, after: right });
      } else {
        const before = savedText(item);
        if (!holds(before, from) || holds(before, right)) continue;
        const after = swap(before, from, right);
        if (item.kind === 'note') changes.push({ target, field: 'text', before, after });
        else if ([...cleanTitle(after)].length <= 24)
          changes.push({ target, field: 'title', before, after: cleanTitle(after) });
      }
    }
    const found = settle(changes);
    if (found) return found;
  }
  if (slipped && !denied.length)
    for (const part of given.filter(({ word }) => word)) {
      const found = settle(
        saved.flatMap((item): Change[] => {
          const after = item.kind === 'note' ? reshaped(item.text, part) : undefined;
          return item.kind === 'note' && after
            ? [{ target: { kind: 'note', id: item.id }, field: 'text', before: item.text, after }]
            : [];
        })
      );
      if (found) return found;
    }
}

// The answer to “要改成……吗”, and nothing longer: a sentence about something else leaves the question open.
export function amendAnswer(input: string): 'yes' | 'no' | undefined {
  const text = input
    .normalize('NFKC')
    .trim()
    .replace(/[,，。.!！~～\s]+/g, ' ')
    .trim();
  if (
    /^(?:嗯+|对+|是|是的|对的|好|好的|行|可以|没错|确认|改吧|改一下|改)(?: ?(?:对|是的|改吧|改一下|就这样|确认|谢谢|麻烦了|吧|啊|呀|哒|嘛))*$/.test(
      text
    ) ||
    /^(?:yes|yep|yeah|yup|ok|okay|sure|right|correct|confirm|go ahead|please do|do it)(?: (?:please|change it|go ahead|thanks|that['’]?s right))*$/i.test(
      text
    )
  )
    return 'yes';
  if (
    /^(?:不|不用|不用了|不要|不改|不改了|别改|先别改|不是|不对|算了|先不改|取消)(?: ?(?:不用改|不改了|算了|谢谢|了|吧))*$/.test(
      text
    ) ||
    /^(?:no|nope|don['’]?t|do not|never ?mind|cancel|leave it)(?: (?:thanks|change it|don['’]?t|leave it|please))*$/i.test(
      text
    )
  )
    return 'no';
}

// ── What was misstated about the user ─────────────────────────────────────────────────────────────────────────
// “说错了，我喜欢的是蓝色”: a color, an interest or a name that was wrong from the start. The rules for facts read the new
// value from `text`. What was saved before is not “以前”, so it does not stay as history. `denied` is what it is not.
export function misstatement(input: string) {
  const text = input.normalize('NFKC').trim();
  if (text.length > 200 || notMine.test(text) || changed.test(text)) return;
  const denied: string[] = [];
  const stated = text
    .replace(opening, '')
    .replace(/(喜欢|叫)的?不是([^,，。;；!！]{1,12}?)[,，]?(?:而)?是/g, (_, verb: string, wrong: string) => {
      denied.push(noun(wrong));
      return verb;
    })
    .replace(
      /[,，\s]*(?:而|并|才)?(?:不是|不叫)([^,，。;；!！是]{1,12})(?=$|[,，。;；!！])|,? *\bnot ([a-z ]{2,20})(?=$|[,.;!])/gi,
      (_, zh?: string, en?: string) => {
        denied.push(noun((zh ?? en)!));
        return '';
      }
    )
    .replace(/(喜欢)的(?:颜色|东西)?(?:其实|应该)?是/g, '$1')
    .trim();
  const slipped = slip.test(text);
  return slipped || denied.length ? { text: stated, denied, slipped } : undefined;
}
// The message says that something was wrong. When nothing was changed by it, the reply may not say otherwise.
export const mentionsCorrecting = (input: string) => {
  const text = input.normalize('NFKC');
  return slip.test(text) && !notMine.test(text);
};

// ── Written answers ───────────────────────────────────────────────────────────────────────────────────────────
// `label` is what the saved thing is called: a plan's title, a person's name. A note is its own words.
export type NamedChange = Change & { label: string };
export type AmendOutcome =
  | { kind: 'ask' | 'done' | 'byhand'; change: NamedChange }
  | { kind: 'which' | 'all'; changes: NamedChange[] }
  | { kind: 'kept' }
  | { kind: 'sensitive'; before: string };
const weekdayZh = '日一二三四五六';
export function changeValue(field: AmendField, value: string, language: ReplyLanguage) {
  const en = language === 'en';
  if (field === 'relation') return (en ? relationEn : relationZh)[value as RelationType];
  if (field !== 'date') return value;
  const weekday = new Date(value).getUTCDay();
  return en
    ? `${value} (${weekdays[weekday]![0]!.toUpperCase()}${weekdays[weekday]!.slice(1, 3)})`
    : `${value}（周${weekdayZh[weekday]}）`;
}
// “「看牙」的日期从 2027-01-08（周五）改成 2027-01-09（周六）”
export function changeText({ field, label, before, after }: Omit<NamedChange, 'target'>, language: ReplyLanguage) {
  const [from, to] = [changeValue(field, before, language), changeValue(field, after, language)];
  if (language === 'en')
    return field === 'date'
      ? `“${label}” from ${from} to ${to}`
      : field === 'relation'
        ? `${label} from ${from} to ${to}`
        : `“${from}” to “${to}”`;
  return field === 'date'
    ? `「${label}」的日期从 ${from}改成 ${to}`
    : field === 'relation'
      ? `「${label}」从${from}改成${to}`
      : `「${from}」改成「${to}」`;
}
const result = (change: NamedChange, language: ReplyLanguage) => {
  const to = changeValue(change.field, change.after, language);
  if (language === 'en')
    return change.field === 'date'
      ? `“${change.label}” is on ${to}`
      : change.field === 'relation'
        ? `${change.label} is your ${to}`
        : `“${to}”`;
  return change.field === 'date'
    ? `「${change.label}」是 ${to}`
    : change.field === 'relation'
      ? `「${change.label}」是你的${to}`
      : `「${to}」`;
};
export function amendReply(language: ReplyLanguage, outcome: AmendOutcome) {
  const en = language === 'en';
  switch (outcome.kind) {
    case 'ask':
      return en
        ? `Should I change ${changeText(outcome.change, language)}? Say “yes” and I will. Until then it stays as it was. You can also decide under “Memory & data”.`
        : `要把${changeText(outcome.change, language)}吗？回「对」我就改，没回之前还是原来的。也可以在「记忆与数据」里决定。`;
    case 'which':
      return en
        ? `Which one do you mean? ${outcome.changes.map((c, i) => `${i + 1}. Change ${changeText(c, language)}.`).join(' ')} Say “the first” and I will change that one. Until then nothing changes.`
        : `你说的是哪一件？${outcome.changes.map((c, i) => `${i + 1}. ${changeText(c, language)}。`).join('')}说「第一件」我就改那一件，没说之前都不动。`;
    case 'done':
      return en ? `Changed: ${result(outcome.change, language)}.` : `改好了，${result(outcome.change, language)}。`;
    case 'all':
      return en
        ? `Changed: ${outcome.changes.map(c => result(c, language)).join('; ')}.`
        : `都改好了：${outcome.changes.map(c => result(c, language)).join('；')}。`;
    case 'kept':
      return en ? 'All right, I left it as it was.' : '好，那就不改，还是原来的。';
    case 'byhand':
      return en
        ? `You added ${outcome.change.label} yourself under “Memory & data”, so please change it there. Nothing has changed yet.`
        : `「${outcome.change.label}」是你在「记忆与数据」里自己加的，要到那里改。现在还没有改动。`;
    case 'sensitive':
      return en
        ? `I did not keep the new version. Health, finances, identity numbers, contact details and other sensitive information are never kept. I have stopped using “${outcome.before}”. Under “Memory & data” you can delete it or go on using it.`
        : `新的内容没有存。健康、财务、证件、联系方式这类敏感信息我都不保存。原来那条「${outcome.before}」已经停用，要删掉还是继续用，在「记忆与数据」里选。`;
  }
}
