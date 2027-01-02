import type { RelationType } from '@meetmomo/momo-contract';
import {
  cleanTitle,
  dateOfPlan,
  excluded,
  localDate,
  monthNames as months,
  overlaps,
  resolveDate,
  spokenNumber,
  valid
} from './events.js';
import { proposals } from './facts.js';
import { asWritten, asYouAndMe, simplified, type ReplyLanguage } from './language.js';
import { noteProblem, noteRequest } from './notes.js';
import { canonicalColor, colorMention, colorStatement, englishPreference } from './preferences.js';
import { respelled, respeltChar } from './kin.js';
import { spokenPieces } from './pieces.js';
import { visitForHealth } from './plans.js';
import { personLabelAllowed, relationCues, relationEn, relationZh } from './understanding.js';
import { unsavedKind } from './unsaved.js';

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
  | { kind: 'sensitive'; target: Change['target']; before: string }
  // The same when more than one could be meant. The new words are left out here already, so nothing can repeat them.
  | { kind: 'withheld'; things: { target: Change['target']; before: string }[] };
// How many things a question may name.
const most = 5;
// “1 月 9 号” is one word, although a space before a Chinese character usually ends a clause. “哦不对，” is “不对，”.
// “你记的对吗” behind a correction asks whether Momo has it, and doubts nothing.
const plainText = (input: string) =>
  withoutStart(asYouAndMe(simplified(input.normalize('NFKC')))).replace(
    /[\s,，。]你(?:那[边儿]?)?记得?的?(?:可对|对[吗不没]|对不对)[?？]?$/,
    ''
  );
const withoutStart = (text: string) =>
  text
    .trim()
    .replace(/^(?:(?:哦|噢|喔|啊|呀|呃|额|诶|欸|哎|唉|嗯|等等|等一下)[,\s]*)+(?=不对)/, '')
    .replace(/(?<=\d)\s+(?=[年月日号点岁楼层班次个排座室])|(?<=\d\s*[年月])\s+(?=\d)/g, '');

// Somebody else's words or slip, a guess, a question or a joke is not a correction. Neither is something that changed: that has a
// past, and its own ways in (“改到…”, “搬到…”).
const notMine =
  /[?？]|是不是|[吗么嘛]$|来着|如果|假如|要是|万一|假设|也许|可能|好像|似乎|不确定|不一定|未必|说不定|没准|不见得|不(?:只|光|仅仅?|单单?)是|不是(?:一般|普通|单纯|简单)的?|不是[^。!！\n]{1,12}就是|以为|本来|原本|开玩笑|逗你|骗你|哈哈|(?:他|她|他们|她们|朋友|同事|同学|室友|老师|老板|妈妈?|爸爸?|别人|人家|书上|网上|新闻)(?:也|就|又|还|刚才|之前)?(?:说|讲|告诉|记错|写错|搞错|弄错|以为)|(?:^|[,，。;；\s])[^我你您刚前次天时先瞎胡再听来都,，。;；\s]{1,4}(?:刚|跟我|和我|也|还)?(?:说|告诉我)(?![错的成是过了])|\b(?:if|maybe|perhaps|might|not sure|just kidding|joking|(?:he|she|they|(?:my )?(?:friend|mom|dad|boss|teacher|sister|brother)) (?:said|says|thought|told|got|was wrong))\b/i;
const changed =
  /现在|如今|目前|最近|不再|已经不|改到|改期|推迟|延期|提前|挪到|改成|改叫|换成|换到|搬[到去来走]|跳槽|辞职|离职|分手|离婚|(?:以后|从今|今后)|下个月开始|\b(?:now|no longer|any ?more|moved|used to|from now on|changed|rescheduled|postponed)\b/i;
const slip =
  /(?:说|讲|记|写|打|搞|弄|看|算)错(?:了|啦|字)?|错字|口误|更正|纠正|记岔|(?:弄|搞|记)混|(?:打|写|说|记)反|瞎说|(?:说|讲|记|写)得?不对|(?:日期|时间|日子|名字)(?:是)?(?:不对|错)|^不对|^不是(?=[,，\s])|\b(?:i misspoke|i mistyped|typo|my mistake|correction|spell?(?:ed|t) .{1,20} wrong|mix(?:ed)? .{1,12} up|backwards|by mistake|shouldn['’]t have|got (?:it|that|this) wrong|(?:that|this)(?:['’]s| is) (?:wrong|not right)|you['’]ve got .{1,40} (?:wrong|down as)|wrong)\b/i;

// “刚才说错了，”, “不对不对，”: what comes before the correction itself.
const opening =
  /^(?:[^,，。!！]{0,8}(?:说|讲|记|写|打|搞|弄)错(?:了|啦|字)?|不对(?:不对)*|口误|更正一下|纠正一下|(?:sorry|oops|no|wait)?[,.!]? ?(?:i misspoke|i mistyped|typo|my mistake|correction))[,，.。:：!！\s]*/i;

const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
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
// What a date in a correction means for a plan. “17号” and “周日” are read from the plan, and so is the year of “1月2号”. What
// names a week is read from the day it is said, like anywhere else.
function dateFor(word: string, planned: string, at: Date, zone: string) {
  const text = word.toLowerCase().replace(/^the |^on /, '');
  const today = localDate(at, zone);
  const bare =
    text.match(/^([\d一二三四五六七八九十]{1,3})[日号]$/)?.[1] ??
    text.match(/^\d{1,2}$/)?.[0] ??
    text.match(/^(\d{1,2})(?:st|nd|rd|th)$/)?.[1];
  if (bare !== undefined) return dateOfPlan({ day: spokenNumber(bare) ?? 0 }, planned, today);
  const weekday = text.match(/^(?:周|星期|礼拜)([一二三四五六日天])$/)?.[1];
  if (weekday) return dateOfPlan({ weekday: '日一二三四五六'.indexOf(weekday.replace('天', '日')) }, planned, today);
  if (weekdays.includes(text)) return dateOfPlan({ weekday: weekdays.indexOf(text) }, planned, today);
  const zh = text.match(
    /^(?:(\d{4})(?:年|-))?([\d一二三四五六七八九十]{1,2})(?:月|[-./])([\d一二三四五六七八九十]{1,3})[日号]?$/
  );
  if (zh) {
    const [month, day] = [spokenNumber(zh[2]!) ?? 0, spokenNumber(zh[3]!) ?? 0];
    const full = `${zh[1]}-${pad(month)}-${pad(day)}`;
    return !zh[1] ? dateOfPlan({ month, day }, planned, today) : valid(full) ? full : undefined;
  }
  const en = text.match(/^([a-z]{3})[a-z]*\.? (\d{1,2})/);
  if (en && months.includes(en[1]!))
    return dateOfPlan({ month: months.indexOf(en[1]!) + 1, day: Number(en[2]) }, planned, today);
  return resolveDate(text, at, zone);
}

// The two halves of a correction: what it says it is not, and what it says it is.
// `about` is what the value is said of: “今天来的” in “今天来的不是小林”.
type Part = { said: string; not: boolean; subject: string; about: string; word: boolean };
const particles = /(?:才对|才是|来的|这个|那个|[啦啊呀哈哦喔吧呢了的嘛耶噢呗\s])+$/;
const noun = (text: string) =>
  text
    .replace(/^(?:之前|刚才|上次|前面)?(?:说的?|写的?|记的?)(?=[^错对])/, '')
    .replace(/^(?:我们?的?|在|去|到|叫|住在|一直|the |my |a |an |on |in |at |to )+/i, '')
    .replace(particles, '')
    .replace(/[“”「」『』"]|(?<![a-z])'|'(?![a-z])/gi, '')
    .trim();
// “不应该是” denies as much as “不是” does. Read as “是”, it would offer the very thing that was denied.
const modal = '(?:应该|应当|可能|应|该|会|能|可以)';
const zhNot = `(?:并|才|又|都|可)?不(?:${modal}?(?:是|叫)|(?:应该|应当|可能|应|该|会)?在|去|喝|吃)|(?:并|绝)非|没有?(?:定|约|安排)?在|没说过?是?|哪(?:里|儿)?是|哪来的|(?:记|写|说|弄|搞|打)成了?`;
const enNot =
  /\b(?:(?:dunno|don['’]t know) why i (?:said|wrote|put)|it['’]?s not|is not|isn['’]t|wasn['’]t|was not|(?:should|could|would|can|wo)n['’]t be|cannot be|not|never said|never)\b/i;
const notWord = new RegExp(`${zhNot}|${enNot.source}`, 'i');
// “长笛不对，我吹的是双簧管”, “绍兴是我瞎说的”: the wrong words come first.
const wrongFirst =
  /^(.{2,16}?)(?:是(?:我|你)?(?:之前|刚才)?(?:瞎说|(?:说|记|写|算|搞|弄|打|看)[错混])(?:人|了|的)*|是错的|(?<!是)不对)$/;
const isWord =
  /(?<=[a-z])['’]s(?= (?:actually )?(?:my|a|an|the) )|(?<![还可但总只于要老不也])(?:应该是|应当是|其实是|而是|就是|是|叫|读|在|去)|\b(?:it['’]?s|that['’]s|is|are|was|but|called|named|meant|at|on|to|in)\b/i;
// Where a sentence is cut without a pause of its own, so that “今天来的” still belongs to the “不是小林” after it.
const cut = '\uE000';
// “是琳琳不是林林”: what comes before the cut is the other half, not a subject.
const subjectOf = (led: string) => {
  const yes = isWord.exec(led);
  if (notWord.test(led) || (yes && noun(led.slice(yes.index + yes[0].length)))) return '';
  return yes ? led.slice(0, yes.index).trim() : led;
};
function parts(text: string): Part[] {
  const clauses = text
    // “是下周日不是下周六” has no pause between its halves.
    .replace(/(?<=[^,，。;；!！\s])(?=(?:并|才|而|可)?不是|不叫|而是|哪来的)/g, cut)
    .replace(/(不是[^,，。;；!！\s]{1,20}?)(?=(?:应该|其实)?是(?!的))/g, '$1,')
    .replace(/\b(?=not (?:my|the|a|an|at|on|in|to)\b)/gi, cut)
    .replace(/\bi said (.{1,30}?),? (?:but|and) i meant\b/gi, 'not $1, it is')
    .replace(
      /(?<!\b(?:is|was|are|am|do|does|did|should|could|would|will|or|and|but|sorry|no|why|it['’]s))(?<=\w) +(?=not )/gi,
      cut
    )
    .split(/([,，。;；!！\n\uE000]|(?<=[a-z])\.(?:\s|$)|\s+(?=[\p{Script=Han}]))/iu);
  return clauses.flatMap((clause, i): Part[] => {
    if (i % 2) return [];
    const line = clause.trim();
    const lead = clauses[i - 1] === cut ? subjectOf(clauses[i - 2]!.trim()) : '';
    const first = noun(wrongFirst.exec(line)?.[1] ?? '');
    if (first && !/日期|时间|日子|名字|^(?:我|你|你说|我说|这|那)$/.test(first))
      return [{ said: first, not: true, subject: '', about: '', word: true }];
    const no = notWord.exec(line);
    if (no) {
      const said = noun(line.slice(no.index + no[0].length));
      const subject = line.slice(0, no.index);
      return said ? [{ said, not: true, subject, about: subject.trim() || lead, word: true }] : [];
    }
    const yes = isWord.exec(line);
    const said = yes ? noun(line.slice(yes.index + yes[0].length)) : noun(line);
    const subject = yes ? line.slice(0, yes.index) : '';
    return said && !(slip.test(line) && !yes) && !/^(?:no|sorry|对|嗯|哎|哦|啊)$/i.test(said)
      ? [{ said, not: false, subject, about: subject.trim() || (yes ? lead : ''), word: !!yes }]
      : [];
  });
}

// What a subject is about, once the words are gone that only say who speaks, how sure they are or that it is a name.
const spoken =
  /(?:我|你)?(?:昨天|前天|今天|早上|刚才|刚刚|之前|上次|前面|刚)?(?:我|你)?(?:跟|和|对|给|向)?(?:你|我)?(?:说|讲|写|打|记|提|告诉)(?:过|到|了|成|错)*(?:你|我)?(?:的(?:时候)?|(?=$))/g;
const hollow =
  /更正|纠正|口误|手滑|嘴瓢|手快|日期|日子|时间|名字|姓名|地点|地方|内容|对了|不对|其实|实际上|应该|应当|明明|的确|确实|真的|一直|从来|根本|压根|绝对|肯定|当然|(?:这|那)(?:个|条|件|位|一)?(?:人|事)?|[他她它人](?:们|家)|[他她它都就也还可才并而又只的了是在啊呀哦嗯诶唉哎哈吧呢订]|住$|['’]s\b|\b(?:it|he|she|they|his|her|their|name|that|this|the|an?|is|are|was|actually|really|in fact|definitely|also|just|still|well|no|sorry|oops|btw|wait)\b/gi;
const bareTopic = (about: string) =>
  about
    .replace(spoken, '')
    .replace(hollow, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const topicOf = (about: string) =>
  bareTopic(about)
    .replace(/我们?|你们?|\b(?:i|my|we|our|you|your)\b/gi, '')
    .trim();
const oneDay =
  /今天|昨天|前天|明天|后天|今晚|昨晚|明晚|今早|昨夜|刚才|刚刚|\b(?:today|yesterday|tonight|tomorrow|last night|this morning)\b/i;
// “我女儿” is not “我儿子”, although both are the user's children. The words for one of them count as the same.
const family = [
  /女儿|闺女|\bdaughter/i,
  /儿子|\bsons?\b/i,
  /爸|父亲|\b(?:dad|father)\b/i,
  /(?<![姑姨舅干大])妈|母亲|\b(?:mom|mum|mother)\b/i,
  /哥|\bbrother/i,
  /弟|\bbrother/i,
  /(?<!小)姐|\bsister/i,
  /妹|\bsister/i,
  /爷爷|外公|姥爷|\bgrand(?:pa|father)\b/i,
  /奶奶|外婆|姥姥|\bgrand(?:ma|mother)\b/i,
  /老公|丈夫|\bhusband\b/i,
  /老婆|媳妇|妻子|太太|\bwife\b/i
];
function otherRelative(said: string, saved: string) {
  const [named, known] = [said, saved].map(text => family.filter(words => words.test(text))) as [RegExp[], RegExp[]];
  return named.length > 0 && known.length > 0 && !named.some(words => known.includes(words));
}
// “今天约会的地方不是河边” says nothing about a kept “我周末常去河边跑步”. A subject has to share something with the thing.
function elsewhere(about: string, item: Exclude<Saved, { kind: 'person' }>, days: (word: string) => boolean) {
  const topic = topicOf(about);
  if (!topic) return false;
  const [once] = topic.match(oneDay) ?? [];
  const text = savedText(item);
  if (once && !holds(text, once) && !(item.kind === 'event' && days(once))) return true;
  if (otherRelative(topic, text)) return true;
  // “我妈喜欢的” is not about what “我对象” likes.
  const who = relationOf(topic);
  if (who && !relationCues[who].test(text)) return true;
  return !overlaps(topic, text) && ![...topic].some(letter => /\p{Script=Han}/u.test(letter) && text.includes(letter));
}
// “小林” and “我和小林”, but not “小林的同事” or “小林和小王”: the person has to be the whole subject.
function isAbout(about: string, person: Extract<Saved, { kind: 'person' }>) {
  return labels(person).some(label => {
    const at = about.toLowerCase().lastIndexOf(label.toLowerCase());
    if (at < 0) return false;
    const [before, after] = [about.slice(0, at), about.slice(at + label.length).replace(/^(?:和|跟|与)我/, '')];
    if (/(?:和|跟|与|、|\band)\s*$/i.test(before) && !/(?:我|\b(?:me|i))\s*(?:和|跟|与|and)\s*$/i.test(before))
      return false;
    return !topicOf(after);
  });
}
// Whether a name that is given can be this person's. “今天来的不是小林” says who came, “我不叫小林” what the user is called, and
// “我姐姐叫小林” is nothing about a friend.
function calls(about: string, person: Extract<Saved, { kind: 'person' }>) {
  const topic = bareTopic(about);
  return !topic || (topic !== '我' && relationOf(topic) === person.relation) || isAbout(about, person);
}
// “我同学的面试”, “小林的面试” and “他面试” are not the user's own “参加面试”, unless its title speaks of that person too.
const pause = /[,，。;；!！\n]|(?<=[a-z])\.(?=\s|$)/i;
const pronoun = /(?<!其)(?:[他她]们?|人家|别人)$|\b(?:his|her|their)$/i;
// What one goes to because of somebody else. “我表哥的婚礼” is the user's own “参加婚礼”.
const attended =
  /婚礼|喜酒|喜宴|生日|满月|聚会|聚餐|派对|典礼|仪式|家长会|演唱会|音乐会|演出|展(?!示|开)|讲座|比赛|\b(?:wedding|birthday|party|graduation|ceremony|lecture)\b/i;
const nickname = '[小老阿](?![师板公婆家组区学时])\\p{Script=Han}';
function somebodyElses(text: string, title: string, people: Extract<Saved, { kind: 'person' }>[]) {
  if (attended.test(title)) return false;
  // Whose it is stands right before the first word that the message shares with the title.
  const lower = text.toLowerCase();
  const shared = [
    ...[...title.matchAll(/(?=(\p{Script=Han}{2}))/gu)].map(([, pair]) => lower.indexOf(pair!)),
    ...(title.toLowerCase().match(/\b(?!(?:the|and|for|with|our|his|her|their)\b)[a-z]{3,}/g) ?? []).map(word =>
      lower.search(new RegExp(`\\b${word}\\b`))
    )
  ].filter(at => at >= 0);
  if (!shared.length) return false;
  const led = text
    .slice(0, Math.min(...shared))
    .split(pause)
    .at(-1)!
    .trim();
  const who = led.replace(/的$|['’]s$/, '').trim();
  const names = people.flatMap(labels);
  if (pronoun.test(who))
    return ![...names, ...Object.values(relationCues), new RegExp(nickname, 'u')].some(cue =>
      typeof cue === 'string' ? holds(title, cue) : cue.test(title)
    );
  // “同学聚会” is the name of a plan, “同学的聚会” and “我同学聚会” are somebody's.
  const relative =
    who !== led
      ? (who.match(/[a-z]+$/i)?.[0] ?? who.slice(-2))
      : who.match(/我(?!们)\p{Script=Han}{1,4}$/u)?.[0].slice(-2);
  const relation = relationOf(relative ?? '');
  const name =
    names.find(label => who.toLowerCase().endsWith(label.toLowerCase())) ??
    who.match(new RegExp(`${nickname}$`, 'u'))?.[0] ??
    (who !== led ? who.match(/\b[A-Z][a-z]+$/)?.[0] : undefined);
  const owner = relation ? relative! : name;
  if (!owner || (relation ? relationCues[relation].test(title) : holds(title, owner))) return false;
  // “我和同学的聚会” is the user's too.
  return !/(?:^|我)(?:和|跟|与|陪)我?$/.test(who.slice(0, -owner.length));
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
const amounts =
  /(?:[上下中]午|早上|晚上)?(?<!周|星期|礼拜)(?:\d+|[零一二两三四五六七八九十百]+)(?<unit>[岁楼层点个位只年周天块元斤])/;
// Where the words stand in what was saved. The space between a number and a Chinese character counts for nothing, since
// “10 点” is “10点”, and part of a number is not that number: there is no “1号” in “21号”.
const numeral = '零〇一二两三四五六七八九十百千';
const loose = (words: string) =>
  words
    .replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')
    .replace(/(?<=\d)\s*(?=\p{Script=Han})|(?<=\p{Script=Han})\s*(?=\d)/gu, '\\s*');
const runsOn = (left: string, right: string) =>
  (/\d\.?$/.test(left) && /^\d/.test(right)) ||
  (/\d$/.test(left) && /^\.\d/.test(right)) ||
  (new RegExp(`(?<!周|星期|礼拜)[${numeral}]$`).test(left) && new RegExp(`^[${numeral}]`).test(right));
function place(text: string, words: string): [number, number] | undefined {
  for (const match of text.matchAll(new RegExp(loose(words), 'gi'))) {
    const [from, to] = [match.index, match.index + match[0].length];
    if (!runsOn(text.slice(0, from), match[0]) && !runsOn(match[0], text.slice(to))) return [from, to];
  }
}
const holds = (text: string, words: string) => !!place(text, words);
// “11 月 12月21号”, “周三周四”: each part of a date comes once, and the larger ones first.
const weekName = '(?:周|星期|礼拜)[一二三四五六日天]';
const some = `\\s*(?:\\d+|[${numeral}]+)\\s*`;
const partOfDay = '\\s*(?:[上中下]午|早上|早晨|晚上|傍晚|凌晨)?\\s*';
const twice = new RegExp(
  `${weekName}${partOfDay}${weekName}|${some}(?:年(?=${some}年)|月份?(?=${some}[年月])|[日号](?=${some}[年月日号])|点${partOfDay}(?=${some}[年月日号点]))`
);
// “2018年2月11号” has more in it than a year.
const furtherNumber = new RegExp(`\\d|${weekName}|[${numeral}][年月日号点岁楼层]`);
// The last step to every new text: only what stands at `from` to `to` is another, and everything around it is as it was.
// Nothing is offered when a number would run into the next one or half of an old date would be left beside the new one.
function put(text: string, [from, to]: readonly [number, number], given: string) {
  const [before, old, after] = [text.slice(0, from), text.slice(from, to), text.slice(to)];
  // Written with spaces before, it still is.
  const words = /\d\s+\p{Script=Han}/u.test(old)
    ? given.replace(/(?<=\d)(?=\p{Script=Han})|(?<=\p{Script=Han})(?=\d)/gu, ' ')
    : given;
  const next = before + words + after;
  // Two numbers with a space between them are fine where there were two before: “B1 15号”.
  const beside = (a: string, b: string) => /\d\s+$/.test(a) && /^\d/.test(b);
  if (runsOn(before, words) || runsOn(words, after) || (twice.test(next) && !twice.test(text))) return;
  if (beside(before, words) && !beside(before, old)) return;
  return next;
}
// Puts the new words where the wrong ones stood. “是小三岁不是五岁” repeats the 小 before them, and “almond milk” for “oat”
// the milk after them, so what stands there already is not said twice.
const swap = (text: string, from: string, to: string) => {
  const at = place(text, from)!;
  const [before, after] = [text.slice(0, at[0]), text.slice(at[1])];
  let [start, end] = [0, to.length];
  // Whole numbers only: “1月2号” does not begin with what stands there in “11月”.
  const whole = (left: string, words: string, right: string) => !runsOn(left, words) && !runsOn(words, right);
  for (let n = to.length - 1; n > 0 && !start; n--) {
    const begins = before.search(new RegExp(`${loose(to.slice(0, n))}\\s*$`));
    if (begins >= 0 && whole(before.slice(0, begins), to.slice(0, n), to.slice(n))) start = n;
  }
  for (let n = end - start - 1; n > 0 && end === to.length; n--) {
    const [same] = after.match(new RegExp(`^\\s*${loose(to.slice(-n))}`, 'i')) ?? [];
    if (same && whole(to.slice(0, -n), to.slice(-n), after.slice(same.length))) end -= n;
  }
  return put(text, at, to.slice(start, end));
};
// “打错字了，老家是嘉兴” denies nothing. It has the shape of what was saved, “我老家在绍兴”, with another end.
const link = '(?:是|在读|在|叫|读|上|喝|吃| is | are | at | in )';
// “我喜欢的季节是秋天” is about a season. “我喜欢的是蓝色” is not.
const between = '(?:的|都|也|就|现在|一直|其实)*';
const week = /(?:周|星期|礼拜)[一二三四五六日天]/g;
function reshaped(text: string, { subject, said }: Part) {
  const about = noun(subject).replace(/(?:一直|从来|应该|其实|明明|都|就)+$/, '');
  if ([...about].length < 2 || !holds(text, about)) return;
  const [now] = said.match(week) ?? [];
  const then = text.match(week) ?? [];
  // “周三下午3点” is more than another day, unless the rest of it is what stands there already.
  const more = now && said.replace(now, '').trim();
  if (now && (!more || holds(text, more)))
    return then.length === 1 && then[0] !== now ? text.replace(then[0], now) : undefined;
  const [, from] = place(text, about)!;
  const end = text.slice(from).match(new RegExp(`^(${between}${link}\\s*)([^,，。;；]{1,20})$`, 'i'));
  if (!end || holds(end[2]!, said)) return;
  // “地下二层B区” and “C区”, “11月20号” and “21号”: only the last part is another one. It has to be the same thing with
  // another number or letter, or a piece of the old value would be left standing.
  const same = loose(said)
    .replace(/[日号]/g, '[日号]')
    .replace(new RegExp(`\\d+|[${numeral}]+`, 'g'), `(?:\\d+|[${numeral}]+)`)
    .replace(/(?<![a-z\\])[a-z](?![a-z])/gi, '[a-z]');
  const last = end[2]!.match(new RegExp(`(?<![\\da-z${numeral}])${same}$`, 'i'));
  return put(text, [from + end[1]!.length + (last?.index ?? 0), text.length], said);
}

// What a correction says around its values.
const aside =
  /(?:刚才|之前|上次|那天|刚刚|前面)|[约订定][的在]|我|你|(?:说|讲|记|写|打|搞|弄|看|算)错(?:了|啦|字)?|口误|(?:更正|纠正)(?:一下)?|不对|没错|没想到|不过|应该|应当|其实|日期|日子|时间|那个|才对|[是在哦哈啊呀啦了的]|\b(?:btw|earlier|had|sorry|oops|no|wait|i misspoke|i mistyped|typo|my mistake|correction|wrong (?:day|date)|got the date wrong|i|got|the|date|wrong|it['’]?s|it is|on|actually|should be|meant|said|is|was)\b/gi;
// Politeness, and the time of day, which only the user's words keep.
const passing =
  /抱歉|不好意思|对不起|麻烦(?:你)?|等(?:一下|等|下)|稍等|[哎诶唉嗯噢呃欸嗨]|(?:上午|中午|下午|早上|早晨|晚上|傍晚|凌晨|半夜)|(?:\d{1,2}|[一二两三四五六七八九十]{1,3})点(?:半|钟|\d{1,2}分?|[一二三四五]?十[一二三四五六七八九]?分?)?|\b(?:my bad|hey|hi|oh|well|ok(?:ay)?|excuse me|(?:in the )?(?:morning|afternoon|evening)|at noon|(?:at )?\d{1,2}(?::\d{2})? ?[ap]m)\b/gi;
// “我看了一下”, “刚翻了短信”, “问过老师了”: that the user has looked or asked names nothing.
const checked =
  /^(?:我|刚才|刚|又|再|重新|去|跟|和)*(?:他们?|她们?|老师|对方|主办方)?(?:看|查|问|翻|想|对|核对|核实|确认|打听|打扰|麻烦)(?:了|过|到|一下|一遍|一眼|你|起来)*\s*(?:他们?|她们?|老师|同事|同学|朋友|对方|主办方|HR|聊天记录|短信|邮件|消息|通知|日历|日程|记录|群|手机|票)?了?$|^(?:i )?(?:have |just )*(?:checked|looked|asked|confirmed|forgot|messed up|was confused)(?: (?:it|up|again|them|him|her|HR|(?:at )?(?:my|the) calendar))*$/i;
// What stands right before a denied date, however it is denied: “没定在”, “不会是”, “别记成”. “不过” and “要不” deny nothing.
const deniesNext = new RegExp(
  [
    `(?:(?<![要得])不(?!过)|没(?:有|法|办法)?(?!想)|(?:并|绝)非|(?<![分特区级个性])别)(?:${modal}|想|要|说|讲|写|记|算|排|放|订|定|约|安排|选|成|到|过|是|在|我|你|给|了|的){0,6}[\\s“”"「『]*$`,
    '哪(?:里|儿|会|能)?(?:是|在|有|来的)$|怎么(?:会|能|可能)(?:是|在|定在)$',
    '(?:记|写|说|弄|搞|听|看|打|当)成了?(?:是|在)?[\\s“”"「『]*$',
    "(?:\\b(?:not|never|cannot)|n['’]t)(?: (?:be|been|say|said|mean|meant|going to|supposed to|scheduled|planned|booked|really|actually|it|it['’]s|is|was|for|on|the)){0,6}\\s*$",
    '\\bdown (?:as|for)\\s*(?:the )?$'
  ].join('|'),
  'i'
);
const deniedBefore =
  /^(?:是)?我?(?:不对|错的|(?:写|记|说|看|弄|搞|打)[错混])|^\s*(?:is|was|['’]s) (?:wrong|not right|incorrect)\b/i;
// “下周日没有演唱会”, “演唱会下周日不开”: some other denial around the only date that is named. Which words it stands on is
// not worked out, so that day is not offered.
const refuses =
  /不(?!过|对|好意思|小心)|没(?!错|想到|问题|事|关系)|(?<![特分区级个])别(?!人)|取消|\bno (?!it|that|wait|the\b|i\b|on\b|next\b)[a-z]|\b(?:not|never|cannot|cancell?ed)\b|n['’]t\b/i;
// Words around the dates that say nothing about what is on that day.
const around =
  /(?:并|绝)非|[不没别]有?(?:应该|应当|可能|[应该会能要说写记算排放订定约选成到过])*|安排|(?:麻烦|请|帮我|给我)?改(?:一下|下|过来)?|刚|手滑|嘴瓢|手快|[而并才可都就也去来要]|n['’]t\b|\b(?:not|isn|wasn|never|next|but|it|should|be|please|change|that)\b/gi;
function dates(
  text: string,
  plans: Extract<Saved, { kind: 'event' }>[],
  people: Extract<Saved, { kind: 'person' }>[],
  slipped: boolean,
  at: Date,
  zone: string
) {
  // “不是下周六”, and “15号不对”, deny a date. The others give one.
  const words = [...text.matchAll(dateWord)].map((match, i, all) => {
    const [before, after] = [text.slice(0, match.index), text.slice(match.index + match[0].length)];
    // As far as the next date, whose own “不是” it may be.
    const until = after.slice(0, all[i + 1] && all[i + 1]!.index - before.length - match[0].length);
    const [rest] = until.split(/\s+(?=\p{Script=Han})/u)[0]!.split(pause) as [string];
    return {
      word: match[0],
      at: match.index,
      led: before.split(pause).at(-1)!,
      not:
        deniesNext.test(before) || deniedBefore.test(after) || (refuses.test(rest) && !(all[i + 1] && rest === until))
    };
  });
  const [given, ...others] = words.filter(({ not }) => !not);
  const denied = words.filter(({ not }) => not);
  if (!given || others.some(({ word }) => word !== given.word) || !(denied.length || slipped)) return [];
  if (!denied.length && refuses.test(given.led)) return [];
  // What is left once the dates are taken out may name the plan.
  const rest = text.replace(dateWord, ' ');
  plans = plans.filter(({ title }) => !otherRelative(rest, title) && !somebodyElses(rest, title, people));
  const named = plans.filter(({ title }) => overlaps(title, rest) || overlaps(rest, title));
  // “说错了，是下周日” says nothing else. “老师今天把答案讲错了” is about something else.
  const unsaid = rest.replace(passing, '').replace(aside, '');
  if (!denied.length && !named.length && /\p{L}/u.test(unsaid)) return [];
  // So is “家长会不是下周六，是下周日”, unless what it speaks of is in the title: “考科二” in “驾照科目二考试”. A clause before the
  // dates counts when it names something, “家长会的时间说错了”, and not when it only says that the user has checked.
  const [first, final] = [words[0]!, words.at(-1)!];
  const last = final.at + final.word.length;
  const before = text
    .slice(0, first.at - first.led.length)
    .split(pause)
    .map(clause => clause.slice(0, slip.exec(clause)?.index).replace(spoken, '').replace(passing, '').trim())
    .map(clause => (checked.test(clause) ? '' : clause.replace(/[了过]|一下|\bi\b/gi, '')));
  const left = [...before, first.led, text.slice(first.at, last), text.slice(last).split(pause)[0]!]
    .join(' ')
    .replace(dateWord, ' ')
    .replace(passing, ' ')
    .replace(spoken, ' ')
    .replace(around, ' ')
    .replace(aside, '')
    .replace(/[^\p{L}\s]/gu, '');
  // One letter is only what one does that day: “不是下周六走”.
  const other = [...new Set(left.replace(/\s/g, ''))];
  const within = ({ title }: { title: string }) =>
    other.length < 2 ||
    (!/[a-z]{2}/i.test(left) && other.filter(letter => !title.includes(letter)).length * 2 < other.length);
  return (named.length ? named : denied.length ? plans.filter(within) : plans).flatMap((plan): Change[] => {
    if (denied.length && !denied.some(({ word }) => dateFor(word, plan.date, at, zone) === plan.date)) return [];
    const date = dateFor(given.word, plan.date, at, zone);
    if (!date || date === plan.date || date < localDate(at, zone)) return [];
    return [{ target: { kind: 'event', id: plan.id }, field: 'date', before: plan.date, after: date }];
  });
}

// Why a new value cannot be kept. Checked when it is offered, and once more before it is written.
export function changeProblem({ field, before, after }: Pick<Change, 'field' | 'before' | 'after'>) {
  if (field === 'text') return noteProblem(after);
  if (field === 'title' && (excluded.test(simplified(after)) || (unsavedKind(after) && !unsavedKind(before))))
    return 'sensitive';
  if (field === 'name' && unsavedKind(after)) return 'sensitive';
}
// Whether a message can correct something at all, before anything saved is read for it.
export function mayAmend(input: string) {
  const text = plainText(input);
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
  const typed = input.normalize('NFKC');
  // “不叫陳杰，叫陳傑” says one name twice for the rules. Where nothing else is found, a character that the message writes in
  // two ways is left as it is.
  const ways = new Map<string, Set<string>>();
  for (const letter of typed) ways.set(simplified(letter), (ways.get(simplified(letter)) ?? new Set()).add(letter));
  const both = new Set([...ways.values()].filter(({ size }) => size > 1).flatMap(letters => [...letters]));
  const asTyped = (text: string) =>
    simplified(text).replace(/[^]/g, (letter, at: number) => (both.has(text[at]!) ? text[at]! : letter));
  return (
    correction(typed, saved, simplified, at, zone) ??
    (both.size ? correction(typed, saved, asTyped, at, zone) : undefined)
  );
}
function correction(
  typed: string,
  saved: readonly Saved[],
  read: (text: string) => string,
  at: Date,
  zone: string | null
): Amendment | undefined {
  const text = read(typed);
  const known = saved.map((item): Saved => {
    if (item.kind === 'note') return { ...item, text: read(item.text) };
    if (item.kind === 'event') return { ...item, title: read(item.title) };
    return { ...item, name: item.name && read(item.name), aliases: item.aliases.map(read) };
  });
  const found = amended(withoutStart(text), known, at, zone);
  if (!found) return;
  // Then no other word of the message is the new name.
  const twice = ({ field, before }: Change) => {
    const way = (from: number) => typed.slice(from, from + before.length);
    return field === 'name' && way(text.indexOf(before)) !== way(text.lastIndexOf(before));
  };
  if ((found.kind === 'change' ? [found.change] : found.kind === 'which' ? found.changes : []).some(twice)) return;
  // What is saved keeps its characters, and the new words come the way they were typed. A name is new as a whole.
  const written = <T extends { target: Change['target']; before: string; after?: string }>(change: T): T => {
    const item = saved.find(({ kind, id }) => kind === change.target.kind && id === change.target.id)!;
    const whole = item.kind === 'note' ? item.text : item.kind === 'event' ? item.title : (item.name ?? '');
    const own = [whole, ...(item.kind === 'person' ? item.aliases : [])].find(label => read(label) === change.before);
    const before = own ?? change.before;
    if (change.after === undefined) return { ...change, before };
    const after = change.after;
    if (item.kind === 'person') return { ...change, before, after: asWritten(typed, after) };
    let [from, left] = [0, 0];
    while (from < Math.min(before.length, after.length) && change.before[from] === after[from]) from++;
    while (left < Math.min(before.length, after.length) - from && change.before.at(-1 - left) === after.at(-1 - left))
      left++;
    // Looked up with what stands beside them in the message too: “小于” is not the “由於” of the next clause.
    const end = after.length - left;
    let [first, last] = [from, end];
    while (first > 0 && text.includes(after.slice(first - 1, last))) first--;
    while (last < after.length && text.includes(after.slice(first, last + 1))) last++;
    const said = asWritten(typed, after.slice(first, last)).slice(from - first, end - first);
    return { ...change, before, after: before.slice(0, from) + said + before.slice(before.length - left) };
  };
  if (found.kind === 'change') return { ...found, change: written(found.change) };
  if (found.kind === 'which') return { ...found, changes: found.changes.map(written) };
  return found.kind === 'sensitive' ? written(found) : { ...found, things: found.things.map(written) };
}
function amended(text: string, saved: readonly Saved[], at: Date, zone: string | null): Amendment | undefined {
  const slipped = slip.test(text);
  const plain = text.replace(opening, '');
  const said = parts(plain);
  const denied = said.filter(part => part.not);
  // What follows “是” comes before a clause that only might be the new value.
  const given = said.filter(part => !part.not).sort((a, b) => Number(b.word) - Number(a.word));
  if (!denied.length && !slipped) return;
  const settle = (changes: Change[]): Amendment | undefined => {
    const unique = changes.filter((c, i) => changes.findIndex(d => d.target.id === c.target.id) === i);
    // The new words are the same for each of them. What may not be kept of one is not repeated for any.
    const never = (change: Change) =>
      changeProblem(change) === 'sensitive' || (change.field === 'title' && visitForHealth(change.after, text));
    if (unique.some(never)) {
      // Only a plan or a note can be put on hold. A person cannot, and none is called what is never kept.
      const things = unique
        .filter(({ target }) => target.kind !== 'person')
        .slice(0, most)
        .map(({ target, before }) => ({ target, before }));
      if (things.length > 1) return { kind: 'withheld', things };
      return things[0] && { kind: 'sensitive', ...things[0] };
    }
    const possible = unique.filter(change => !changeProblem(change));
    if (possible.length > 1) return { kind: 'which', changes: possible.slice(0, most) };
    return possible[0] && { kind: 'change', change: possible[0] };
  };
  const events = saved.filter(item => item.kind === 'event');
  const people = saved.filter(item => item.kind === 'person');
  // “不是彬，是文武斌的斌” about somebody who is saved.
  const named = people.flatMap(({ id, name, relation }) => (name ? [{ id, name, relation }] : []));
  const rename = ({ id, name: before }: { id: string; name: string }, after: string) =>
    settle(personLabelAllowed(after) ? [{ target: { kind: 'person', id }, field: 'name', before, after }] : []);
  const char = respeltChar(
    text,
    named.map(({ name }) => name)
  );
  const whose = named.filter(({ name }) => name === char?.name);
  if (char && whose.length === 1) return rename(whose[0]!, char.now);
  if (zone && new RegExp(dateWord.source, 'iu').test(text)) {
    const moved = settle(dates(text, events, people, slipped, at, zone));
    if (moved) return moved;
  }
  // “小林是我同事，不是同学”: a person by name, or the only one with the relation that is denied.
  const mentioned = people.filter(person => labels(person).some(label => holds(plain, label)));
  const stated = given.find(({ said }) => relationOf(said));
  const relation = stated && relationOf(stated.said);
  if (relation) {
    const related = denied.filter(({ said }) => relationOf(said));
    const wrong = related.map(({ said }) => relationOf(said));
    // “小林的同事不是我同学” and “老张不是我同学” are about somebody else, and “我不是同学” about the user.
    const subjects = [stated, ...related].map(({ about }) => about).filter(about => bareTopic(about));
    const candidates = (mentioned.length ? mentioned : people).filter(
      person =>
        subjects.every(about => isAbout(about, person)) &&
        (wrong.length ? wrong.includes(person.relation) : mentioned.length > 0 && slipped)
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
  // “名字写错了，是林月”: a name as long as a saved one that begins the same way and differs in a letter or two. What the user
  // is called, “我的名字写错了，是小汪”, has rules of its own.
  const own = /我(?:自己)?的?(?:名字|姓名)|我姓|叫我|称呼我|\bmy (?:own |first |last )?name\b/i;
  if (slipped && !denied.length && /名字|姓名|叫|\b(?:name|spell)/i.test(text) && !own.test(text)) {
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
        const after =
          before &&
          given.flatMap(({ said, word, about }) => (word && calls(about, person) && close(said, before)) || [])[0];
        return before && after && personLabelAllowed(after)
          ? [{ target: { kind: 'person', id: person.id }, field: 'name', before, after }]
          : [];
      })
    );
    if (found) return found;
  }
  // “不是河边，是公园”: the denied words stand in what was saved, and the new ones take their place.
  const days = (word: string) => !!zone && events.some(({ date }) => resolveDate(word, at, zone) === date);
  for (const { said: wrong, about } of denied) {
    const instead = given.find(({ said }) => said !== wrong && [...said].length <= 20);
    let right = instead?.said;
    const subjects = [about, instead?.about ?? ''];
    let from = wrong;
    // “七岁是我算错的，它今年九岁”: only the number is different.
    const amount = wrong.match(amounts);
    const other =
      right &&
      amount &&
      right.match(new RegExp(`${amounts.source.replace(/\(\?<unit>.*$/, '')}${amount.groups!.unit}`));
    if (amount && other && !furtherNumber.test(right!.replace(other[0], ''))) [from, right] = [amount[0], other[0]];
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
        if (
          subjects.every(about => calls(about, item)) &&
          labels(item).includes(wrong) &&
          !own.test(text) &&
          personLabelAllowed(right) &&
          [...right].length <= 8
        )
          changes.push({ target, field: 'name', before: wrong, after: right });
      } else {
        if (subjects.some(about => elsewhere(about, item, days))) continue;
        const before = savedText(item);
        if (!holds(before, from) || holds(before, right)) continue;
        const after = swap(before, from, right);
        if (!after) continue;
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
  // “同事名字写错了，是裘然”: another first letter, and it is said whose name it is.
  const other = slipped && !denied.length && /名字|姓名/.test(text) && !own.test(text) && respelled(text, named);
  if (other) return rename(other, other.now);
}

// The answer to “要改成……吗”, and nothing longer: a sentence about something else leaves the question open.
export function amendAnswer(input: string): 'yes' | 'no' | undefined {
  const text = simplified(input.normalize('NFKC'))
    .trim()
    .replace(/[,，。.!！~～\s]+/g, ' ')
    .trim();
  if (
    /^(?:嗯+|对|是|是的|对的|好|好的|行|可以|没错|确认|改吧|改一下|改)(?: ?(?:对|是的|改吧|改一下|就这样|确认|谢谢|麻烦了|吧|啊|呀|哒|嘛))*$/.test(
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

// To “要取消……吗” “取消” is a yes.
export function offAnswer(input: string) {
  const text = simplified(input.normalize('NFKC')).replace(/[,，。.!！~～\s]+/g, '');
  if (/^(?:对|嗯+|好)?(?:取消|cancelit)(?:吧|掉|了|它)?$/i.test(text)) return 'yes';
  return /^先?(?:别|不用?|不要|没)取消/.test(text) ? 'no' : amendAnswer(input);
}
// “唉 取消 人家都忙成那样了” is one as well, right behind that question. Anywhere else it may be about anything.
const justCancel = /^(?:对|嗯|好|那)?(?:就)?取消(?:吧|掉|了|它)?$/;
const noCancel = /(?:别|不用?|不要|没[有说]?|不是|谁说|什么).{0,4}取消|取消什么|(?:[吗呢]|[好行对]不[好行对])$/;
export function alsoCancels(input: string) {
  const said = spokenPieces(simplified(input.normalize('NFKC'))).map(({ text }) => text);
  return said.some(one => justCancel.test(one)) && !said.some(one => noCancel.test(one));
}

// ── What was misstated about the user ─────────────────────────────────────────────────────────────────────────
// “说错了，我喜欢的是蓝色”: a color, an interest or a name that was wrong from the start. The rules for facts read the new
// value from `text`. What was saved before is not “以前”, so it does not stay as history. `denied` is what it is not.
// `about`: it says that it is their favorite color. “我最喜欢的颜色不是紫色了，是蓝色” is read the same way, but 紫色 was right
// until now: `moved`.
const ownColor = /(?:喜欢|爱)的?颜色|\bmy fav(?:ou?rite)? colou?r\b/i;
export function misstatement(input: string) {
  const typed = input.normalize('NFKC').trim();
  const text = simplified(typed);
  const about = ownColor.test(text);
  if (text.length > 200 || notMine.test(text) || (changed.test(text) && !about)) return;
  const denied: string[] = [];
  const deny = (wrong: string) => denied.push(noun(wrong));
  const stated = text
    .replace(opening, '')
    .replace(
      /(喜欢|最爱|叫|爱好|兴趣)的?(?:颜色)?(?:其实|应该|现在|已经|早就)?不是([^,，。;；!！]{1,12}?)[,，\s]*(?:而|其实|应该|现在|最近|已经|都)?(?:是|(?:改|换|变)成)了?/g,
      (_, topic: string, wrong: string) => {
        deny(wrong);
        return /爱好|兴趣/.test(topic) ? `${topic}是` : topic;
      }
    )
    .replace(
      /\b(is|are)(?: not|n['’]t) ([a-z ]{2,20}?)(?:,? but|, ?it(?:['’]s| is)) /gi,
      (_, is: string, wrong: string) => {
        deny(wrong);
        return `${is} `;
      }
    )
    .replace(
      /[,，\s]*(?:而|并|才)?(?:不是|不叫)([^,，。;；!！是]{1,12})(?=$|[,，。;；!！])|,? *\bnot ([a-z ]{2,20})(?=$|[,.;!])/gi,
      (_, zh?: string, en?: string) => {
        deny((zh ?? en)!);
        return '';
      }
    )
    .replace(/(喜欢)的(?:颜色|东西)?(?:其实|应该)?是/g, '$1')
    .trim();
  // Whoever names the topic means the color, whatever is on record.
  const slipped = slip.test(text) || (about && denied.length > 0);
  const moved = changed.test(text) || (about && /不是[^,，。;；!！]{1,8}色了/.test(text));
  // A name is kept in the characters it was given in.
  return slipped || denied.length ? { text: asWritten(typed, stated), denied, slipped, about, moved } : undefined;
}
// “说错了，是蓝色” and “不是紫色，是蓝色” do not say what is blue. Right after their favorite color came up it is that one, and
// this is the message with that in it. Besides the colors nothing may be left that says something, or a thing is meant.
const nothingElse =
  /你(?:刚才|之前|上次|又|都)?[说讲记写搞弄](?:错|反|的?不对)|不对吧?|不是|(?:早就|已经)?不喜欢\s*了|手滑|嘴瓢|口误|更正|纠正|一下|抱歉|不好意思|对不起|现在|刚才|刚刚|之前|上次|其实|应该|应当|喜欢|颜色|改成|换成|[我说讲记写打搞弄错反了啦的是而才最都对啊呀哦喔噢呃额诶欸哎嗯嘛呢哈]|\b(?:sorry|oops|no|nope|nah|wait|actually|my (?:mistake|bad|fav(?:ou?rite)?)|typo|correction|i(?:['’]m)?|mea?nt?|to|say|said|it(?:['’]?s)?|is|that(?:['’]?s)?|wrong|misspoke|mistyped|not|but|should|be|now|colou?r)\b/gi;
const nothingLeft = (rest: string) => !/[\p{L}\p{N}]/u.test(rest.replace(nothingElse, ''));
const disagrees = /^[^,，。!！]{0,3}(?:错[了啦]|不是)|^(?:no|nope|nah|wait|sorry|oops)\b|不喜欢了/i;
const denied = /(?:不是|\bnot)\s*$/i;
export function bareColor(input: string, stored: string) {
  const text = simplified(input.normalize('NFKC').trim());
  if (text.length > 40 || notMine.test(text)) return;
  const given = new Set<string>();
  const wrong = new Set<string>();
  const rest = text
    // “是橙的” is 橙色 here.
    .replace(/([红橙黄绿青蓝紫粉黑白灰棕金银])的/g, '$1色')
    .replace(colorMention, (word, at: number, whole: string) => {
      const color = canonicalColor(word);
      if (color) (denied.test(whole.slice(0, at)) ? wrong : given).add(color);
      return ' ';
    });
  const [color, ...others] = given;
  if (!color || color === stored || others.length || !nothingLeft(rest)) return;
  // Another color was denied, or nothing says that something is wrong.
  if (wrong.size ? !wrong.has(stored) : !slip.test(text) && !disagrees.test(text)) return;
  return `${changed.test(text) ? '我现在喜欢' : '说错了，我喜欢'}${color}`;
}
// What came right before a bare correction. `gave`: the color on record came from that message.
export type ColorBefore = { input: string; reply: string; gave: boolean };
// Momo's words with the color on record as ◆. Only “你喜欢◆” says what the user likes: “我也喜欢◆” is Momo's own, and “你喜欢的◆” or
// “◆, your favorite” is the color of a thing.
const theyLike = [
  /你(?:(?:之前|上次|刚才|刚刚|以前)?(?:说|提|讲)过?|告诉过?我|跟我(?:说|提|讲)过?|自己|一直|现在|也|就|还|不是|是){0,4}(?:最|更|很|特别|比较|挺|超)?(?:喜欢|喜爱|偏爱|钟意|爱)(?:的(?:颜色)?(?:就|应该|一直|好像)?是)?\s*◆(?!的[^\s,，。!！?？])/g,
  /◆(?:才|就|一直)?是你(?:现在|自己)?(?:最|更)?(?:喜欢|喜爱|爱|钟意)的(?:颜色)?(?![^\s,，。!！?？呀啊哦呢吧嘛])/g,
  /\byou(?:['’]ve)?(?: (?:mentioned|said|told me|that|you|really|also|still|do|just|once|always)){0,5} (?:like|love|prefer) (?:the colou?r )?◆(?! (?!(?:best|most|the best|the most|right|too|and|but|so|now)\b)[a-z])/g,
  /\byour fav(?:ou?rite)?(?: colou?r)?(?: is|['’]s) ◆(?! (?!(?:right|and|but|so|now)\b)[a-z])|◆ is your fav(?:ou?rite)?(?: colou?r)?(?! [a-z])/g
];
const withoutLiking = (reply: string) => theyLike.reduce((rest, rule) => rest.replace(rule, ' '), reply);
const onlyAsksThat =
  /我?还?(?:记得|记着)|没记错的话|所以|那么?|对吧|对不对|对吗|是吧|是吗|是不是|没错吧|[嗯哦呀啊呢吗吧嘛]|\b(?:right|correct|i remember|so|ok)\b/g;
// “紫色很好看”, “原来喜欢紫色呀”: after the user has said it, the color alone is still that one. “你的书包也是紫色” is another.
const echoed = /(^|[\s,，、。;；:：!！~～「“"])(?:(?:原来|哇|哦|嗯|最|很){0,2}(?:喜欢|爱))?◆/g;
const asksTheirs =
  /我(?:自己|现在|目前|平时|到底|究竟|以前|之前|最|更|都|还){0,3}(?:喜欢|爱|钟意)(?:的(?:颜色)?(?:是)?)?(?:什么|啥|哪(?:一)?(?:种|个)?)(?:颜?色)?(?:来着|[吗呢啊呀嘛])?(?![^\P{L}你您])|我(?:最|更)?(?:喜欢|爱|钟意)的?颜色|\bwhat (?:colou?rs? )?(?:do |did )?i (?:like|love|prefer)\b(?! [a-z])|\bmy fav(?:ou?rite)? colou?rs?\b|\bcolou?r (?:do |did )?i (?:like|love|prefer)\b/iu;
// “说错了” takes back the user's own words, whatever Momo asked in between. “不是” may also be the answer to that.
const ownSlip =
  /(?:说|讲|打|写)(?:错|反)|口误|手滑|嘴瓢|\b(?:i (?:misspoke|mistyped|mea?nt)|typo|my (?:mistake|bad)|mea?nt to)\b/i;
// Whether the bare correction can only be about the favorite color: the user has just given it, or asked for it, and no
// thing and nobody else came up in between. In doubt it is not, and the model answers.
export function spokeOfColor(typed: string, { input, reply, gave }: ColorBefore, stored: string, at: Date) {
  const said = simplified(typed);
  const mark = (text: string) =>
    simplified(text.normalize('NFKC')).replace(colorMention, word => (canonicalColor(word) === stored ? '◆' : word));
  const before = simplified(input.normalize('NFKC'));
  const told =
    (gave || proposals(input, at).some(({ key, value }) => key === 'color' && value === stored)) &&
    before.split(pause).every(clause => {
      const rest = clause.replace(colorMention, ' ');
      return (
        rest === clause || !!colorStatement(clause.trim()) || nothingLeft(rest.replace(/讨厌|不喜欢|\bhate\b/gi, ''))
      );
    });
  if (told && ownSlip.test(said) && !/[你您]/.test(said)) return true;
  const answer = mark(reply).toLowerCase();
  // “你喜欢◆，对吧？” asks about just that, and so does “◆？” right after the user has said it. Any other question may be what
  // was answered. Only “不对” answers no question, unless that one is a guess or about a color, too.
  const questions = answer.split(/(?<=[。！!？?\n])/).filter(sentence => /[？?]$/.test(sentence));
  const open = questions.filter(sentence => {
    const rest = withoutLiking(told ? sentence.replace(echoed, '$1') : sentence);
    return /[\p{L}\p{N}◆]/u.test(rest.replace(onlyAsksThat, ''));
  });
  const firm = told && slip.test(said) && !/^[^,，。!！]{0,3}不是|^(?:no|nope|nah)\b/i.test(said);
  const colored = (text: string) =>
    /[◆色也猜]|\b(?:colou?r|too|also|guess)\b/.test(text) || text.search(colorMention) >= 0;
  if (open.length && (!firm || open.some(colored))) return false;
  const rest = withoutLiking(answer);
  const liking = rest !== answer;
  // “早就不喜欢了，现在喜欢灰色” says itself that it is about what they like.
  if (liking && /喜欢|爱|\b(?:like|love|prefer|fav)/i.test(said)) return true;
  if (told) return !rest.replace(echoed, '$1').includes('◆');
  return liking && !rest.includes('◆') && (questions.length > 0 || asksTheirs.test(before));
}
// “我现在不喜欢紫色了，喜欢蓝色” does not say again who likes it, and “别再说我喜欢紫色了，我喜欢的是蓝色” not that it is about colors. Right
// after the user's own words about the color on record it is clear. After “我奶奶不喜欢紫色了” and “小雨不喜欢紫色了” it is not.
const unnamed = /^(\s*(?:但是?|而|不过)?)((?:其实|还是|现在|最近|如今){0,2}(?:最|更)?(?:喜欢|爱))/;
const unsaid = /^(\s*)(我(?:其实|现在)?(?:最|更)?(?:喜欢|爱))的(?:其实|应该|现在)?是/;
export function withSubject(input: string, stored: string) {
  const typed = input.normalize('NFKC');
  const text = simplified(typed);
  if (text.length > 200 || notMine.test(text)) return input;
  let own = false;
  const found = [...text.matchAll(/[^,，。;；!！\n]+/g)].flatMap(({ 0: clause, index }) => {
    const [all, lead = '', likes = ''] = (own && (unnamed.exec(clause) ?? unsaid.exec(clause))) || [];
    const mine = /(?<![和跟给对问诉])我[^我]*$/.exec(clause)?.[0].trim();
    own = !!mine && colorStatement(mine.replace(/^我(?:以前|之前|原来|本来|曾经)/, '我'))?.color === stored;
    const from = index + lead.length;
    return all === undefined ? [] : [{ from, to: index + all.length, likes: likes.replace(/^(?!我)/, '我') }];
  });
  // From the end, so that the places before it stay the same.
  return found.length
    ? found.reduceRight((said, { from, to, likes }) => said.slice(0, from) + likes + said.slice(to), typed)
    : input;
}
// Whether it says that this saved value was wrong. “紫” and “purple” name the same color as “紫色”, and “photography” is 摄影.
// What was denied is in simplified characters already.
export const denies = ({ denied }: { denied: readonly string[] }, value: string) =>
  denied.some(
    wrong =>
      wrong === simplified(value) ||
      wrong.toLowerCase() === englishPreference(value) ||
      (value.endsWith('色') && canonicalColor(wrong) === value)
  );
// The message says that something was wrong, or denies one value and gives another: “看牙是 9 号，不是 8 号”. When nothing was
// changed by it, the reply may not say otherwise. Work on a text is another matter, that may well have been changed.
const editing =
  /翻译|译成|改写|润色|扩写|缩写|续写|仿写|造句|错别字|病句|语病|\b(?:translate|rewrite|rephrase|paraphrase|proofread|summari[sz]e)\b/i;
// A text that Momo was asked to write. “帮我” alone asks for anything, and “我还要写作文” is the user's own work.
const writing =
  /(?:写|(?<!模)拟|起草|编)(?![了过完着])[^,，。;；!！?？\n]{0,12}?(?:通知|公告|启事|邀请|请柬|请假条|便条|邮件|信|短信|消息|文案|文章|作文|情书|台词|稿|诗|词|歌|故事|小说|剧本|段子|笑话|祝福|致辞|发言|演讲|介绍|简历|评论|评价|报告|总结|周报|日报|计划|方案|申请|检讨|日记|标题|代码|脚本|程序|函数|句|段|篇)|\b(?:write|draft|compose)\b(?! (?:(?:it|this|that) )?down)/i;
const ownWork = /(?<![帮给替])我(?!.*你)|\bi\b(?!.*\byou\b)/i;
const asksForText = (text: string) =>
  text.split(pause).some(clause => {
    const found = writing.exec(clause);
    return !!found && !ownWork.test(clause.slice(0, found.index));
  });
export function worksOnWriting(input: string) {
  const text = simplified(input);
  return editing.test(text) || asksForText(text);
}
// “翻译一下，我最喜欢的颜色其实是蓝色” gives a text, and says nothing about the user. “翻译作业终于写完了” and “我妈是翻译” ask for
// nothing, and the color after them is the user's.
function asksToEdit(clause: string) {
  const found = editing.exec(clause);
  if (!found) return false;
  const before = clause.slice(0, found.index);
  // After “你” or “想” it is a wish again: “我想请你翻译”.
  const lately = before.split(/[你您想要]/).at(-1)!;
  const after = clause.slice(found.index + found[0].length);
  if (/^[a-z]/i.test(found[0]))
    return /^\W*(?:(?:please|pls|can|could|would|will|you|u|help|me|now|and|then|just|to)\W+){0,6}$/i.test(before);
  return (
    !/(?<![帮给替让请])我/.test(lately) &&
    !/^[完好过了]/.test(after) &&
    (/[帮请把能替]|麻烦|可以/.test(before) || /^(?:一下|一段|一句|下|成|[:：这句段给出]|$)/.test(after))
  );
}
const howToSay =
  /(?:文|语|话)(?:里|中)?(?:该|要)?(?:怎么|如何|咋)(?:说|写|讲|念|表达)|(?:怎么|如何)(?:翻译|用[^,，。]{1,4}[文语]说)|(?:文|语)(?:是什么|是啥)|\bhow (?:do|would|should|can|could|to) (?:(?:you|i|we) )?(?:say|spell)\b/i;
const filler = '(?:我|我是|是|也|还|就是|只是|其实|跟你|但|不过|哈|嘿|嘻|[啊哦嗯诶欸]){0,4}';
const ended = '[的呢啦啊呀哈嘿嘻了吧哦诶欸~\\s]*$';
const unsure = new RegExp(
  `^${filler}(?:不(?:太|是很|大|怎么)?(?:确定|肯定|清楚)|说不准|没想好|拿不准)${ended}|^(?:(?:but|well|though|and|so|i['’]m|i am|im) ){0,3}(?:not (?:really |quite |so |too |100% )?sure|unsure)(?: (?:though|yet|about that|about it))?$`,
  'i'
);
// Said after the color: “骗你的”.
const takenBack = new RegExp(
  `^${filler}(?:骗你|逗你|开个?玩笑|说着玩|闹着玩|瞎说|乱说|随口说)${ended}|^(?:(?:haha|i['’]m|i am|im|nah|no) ){0,3}(?:just |only )?(?:kidding|joking|jk|messing with you)\\b|^(?:said|says|sang|sings|wrote) `,
  'i'
);
// “歌里唱，我最喜欢的颜色是蓝色”, “他说，…”: the next words are somebody else's.
const quotes = /(?:[他她它]|主角|角色|[歌书诗剧]|小说|电影|故事|台词)[^,，。]{0,8}(?:说|唱|写道?|写着|问|喊|念|道)$/;
// Whether a favorite color in this message may be somebody else's or nobody's. What Momo is asked to write can be about the
// user: then it never takes the place of the color on record, but the first one counts.
export function colorInText(input: string, stored?: string | null) {
  const text = simplified(input.normalize('NFKC'));
  const clauses = text.split(pause).map(clause => clause.trim());
  if (
    (stored && asksForText(text)) ||
    clauses.some(clause => asksToEdit(clause) || howToSay.test(clause) || unsure.test(clause))
  )
    return true;
  let stated = false;
  return clauses.some((clause, i) => {
    if (colorStatement(clause)) {
      stated = true;
      return i > 0 && quotes.test(clauses[i - 1]!);
    }
    return stated && takenBack.test(clause);
  });
}
// `earlier`: what the user wrote before in this conversation, latest last. Right after “帮我写个通知”, “时间不是周六，是周日” is
// about the notice, unless it says that something was wrong. “你那边能改吗” behind it asks Momo to put it right and doubts nothing.
export const mentionsCorrecting = (input: string, earlier: readonly string[] = []): boolean => {
  const text = plainText(input).replace(/(?:你[那这]?[边儿]?)?(?:能|可以|好)改(?:一下|过来)?[吗不]?$/, '');
  if (editing.test(text)) return false;
  if (slip.test(text)) return !notMine.test(text);
  if (!mayAmend(text)) return false;
  const said = parts(text);
  if (!said.some(part => part.not) || !said.some(part => !part.not && part.word)) return false;
  const task = earlier.findLast(before => !mentionsCorrecting(before));
  return !task || !worksOnWriting(task) || !!noteRequest(task);
};

// ── Written answers ───────────────────────────────────────────────────────────────────────────────────────────
// `label` is what the saved thing is called: a plan's title, a person's name. A note is its own words.
export type NamedChange = Change & { label: string };
export type AmendOutcome =
  | { kind: 'ask' | 'done' | 'byhand'; change: NamedChange }
  | { kind: 'which' | 'all'; changes: NamedChange[] }
  // A confirmed plan that somebody says is off. `notes`: what they asked to have remembered about it, which is over with it.
  | { kind: 'off' | 'dropped'; title: string; date: string; notes?: readonly string[] }
  | { kind: 'kept' }
  // What the question was about has changed since, or was decided elsewhere.
  | { kind: 'gone' }
  | { kind: 'sensitive'; before: string; also?: string[] }
  | { kind: 'withheld'; befores: string[] };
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
// How the answer begins once something was called off or put right.
const cancelledMarks = ['取消了，', 'Cancelled: '] as const;
const changedMarks = ['改好了，', 'Changed: '] as const;
export const doneMarks = [...cancelledMarks, ...changedMarks, '都改好了：'];
const withheldZh = '新的内容没有存。健康、财务、证件、联系方式、密码和开门的码这类敏感信息我都不保存。';
const withheldEn =
  'I did not keep the new version. Health, finances, identity numbers, contact details, passwords, door codes and other sensitive information are never kept.';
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
    case 'off': {
      const day = changeValue('date', outcome.date, language);
      return en
        ? `Should I cancel “${outcome.title}” on ${day}? Say “yes” and I will cancel it. Until then it stays. You can also decide under “Memory & data”.`
        : `要取消 ${day}的「${outcome.title}」吗？回「对」我就取消，没回之前还在。也可以在「记忆与数据」里决定。`;
    }
    case 'dropped': {
      const day = changeValue('date', outcome.date, language);
      const notes = outcome.notes ?? [];
      if (en)
        return `${cancelledMarks[1]}“${outcome.title}” on ${day} no longer counts as a plan.${
          notes.length
            ? ` The plan in what you asked me to remember, ${notes.map(text => `“${text}”`).join(' and ')}, no longer counts either. You can delete those words under “Memory & data”.`
            : ''
        }`;
      return `${cancelledMarks[0]}${day}的「${outcome.title}」不再算你的安排。${
        notes.length
          ? `你让我记住的${notes.map(text => `「${text}」`).join('和')}也不再当成要做的事，想删掉就到「记忆与数据」。`
          : ''
      }`;
    }
    case 'done':
      return en
        ? `${changedMarks[1]}${result(outcome.change, language)}.`
        : `${changedMarks[0]}${result(outcome.change, language)}。`;
    case 'all':
      return en
        ? `${changedMarks[1]}${outcome.changes.map(c => result(c, language)).join('; ')}.`
        : `都改好了：${outcome.changes.map(c => result(c, language)).join('；')}。`;
    case 'kept':
      return en ? 'All right, I left it as it was.' : '好，那就不改，还是原来的。';
    case 'gone':
      return en
        ? 'Nothing was changed just now, because the correction I asked about is no longer waiting. What I keep is under “Memory & data”. If it still needs changing, tell me once more.'
        : '这次没有改动，因为刚才问的那处更正已经不在等确认了。现在记着什么，在「记忆与数据」里看。还要改的话，再跟我说一遍。';
    case 'byhand':
      return en
        ? `You added ${outcome.change.label} yourself under “Memory & data”, so please change it there. Nothing has changed yet.`
        : `「${outcome.change.label}」是你在「记忆与数据」里自己加的，要到那里改。现在还没有改动。`;
    case 'sensitive': {
      const befores = [outcome.before, ...(outcome.also ?? [])];
      return en
        ? `${withheldEn} I have stopped using ${befores.map(text => `“${text}”`).join(' and ')}. Under “Memory & data” you can delete it or go on using it.`
        : `${withheldZh}原来那条${befores.map(text => `「${text}」`).join('')}已经停用，要删掉还是继续用，在「记忆与数据」里选。`;
    }
    case 'withheld':
      return en
        ? `${withheldEn} Which one do you mean? ${outcome.befores.map((text, i) => `${i + 1}. “${text}”.`).join(' ')} Say “the first” and I will stop using that one. Until then nothing changes.`
        : `${withheldZh}你说的是哪一件？${outcome.befores.map((text, i) => `${i + 1}. 「${text}」。`).join('')}说「第一件」我就先停用那一件，没说之前都不动。`;
  }
}
// The same question in one sentence, for the end of a reply that answers what happened: “周五那场球我不去了 室友出车祸了”.
export function offQuestion(language: ReplyLanguage, { title, date }: { title: string; date: string }) {
  const day = changeValue('date', date, language);
  return language === 'en'
    ? `Should I cancel “${title}” on ${day}? Say “yes” and I will cancel it.`
    : `要取消 ${day}的「${title}」吗？回「对」我就取消。`;
}
// The same for one thing that was put right, behind a reply to the rest of the message.
export function changeQuestion(language: ReplyLanguage, change: NamedChange) {
  return language === 'en'
    ? `Should I change ${changeText(change, language)}? Say “yes” and I will change it.`
    : `要把${changeText(change, language)}吗？回「对」我就改。`;
}
// “说错了 是晓云不是晓芸 我打字从来不看屏幕”: they say more than what was wrong, and that wants an answer as well. How they found out is no more.
const aboutIt =
  /是|不叫|应该|才对|[错混岔反]|改|更正|纠正|口误|瞎说|不对|[记存谢]|麻烦|不好意思|对不起|抱歉|刚才|刚刚|[看问查翻]了|短信|通知|日历|不变|没变|照[旧常]|一样|[哈嘿呵嘻]{3}|\b(?:not|(?:it|that|s?he)(?:['’]?s| is| was)|wrong|typo|mistake|meant|misspoke|mistyped|correction|change|fix|check(?:ed)?|thanks?|sorry)\b/i;
export const saysMoreThanIt = (input: string) =>
  spokenPieces(simplified(input.normalize('NFKC'))).some(
    ({ text }) =>
      !aboutIt.test(text) &&
      text.search(dateWord) < 0 &&
      (text.match(/\p{Script=Han}/gu)?.length ?? 0) + text.split(' ').length > 4
  );
// Whether a reply asked about a change, so that “对” or “第一件” after it is never left to a model.
export function amendAsked(reply: string): 'ask' | 'which' | 'off' | undefined {
  const from = (...starts: string[]) => reply.slice(Math.max(...starts.map(start => reply.lastIndexOf(start)), 0));
  const end = from('要取消 ', 'Should I cancel ');
  if (/^要取消 .*回「对」我就取消|^Should I cancel .* Say “yes” and I will cancel/s.test(end)) return 'off';
  if (
    /^要把.*回「对」我就改|^Should I change .* Say “yes” and I will(?:\.| change)/s.test(
      from('要把', 'Should I change ')
    )
  )
    return 'ask';
  // The question may come after what was left out, and its choices before how to answer.
  const asks = (kept: string, question: string, answer: string) => {
    const at = reply.startsWith(kept) ? reply.indexOf(question, kept.length) : reply.startsWith(question) ? 0 : -1;
    return at >= 0 && reply.includes(answer, at + question.length);
  };
  if (
    asks('新的内容没有存。', '你说的是哪一件？1. ', '说「第一件」我就') ||
    asks('I did not keep the new version.', 'Which one do you mean? 1. ', 'Say “the first” and I will')
  )
    return 'which';
}
