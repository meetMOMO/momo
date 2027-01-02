import { worksOnWriting } from './amend.js';
import { cityAt } from './cities.js';
import { inDoubt, proposals, statedFacts, type Proposal } from './facts.js';
import { reportsHardship, statesFeeling } from './feelings.js';
import { soundsFinal } from './forget.js';
import { asWritten, simplified, withoutEnd } from './language.js';
import { spokenPieces } from './pieces.js';
import { inDistress } from './policy.js';
import { colorStatement, likelyColor } from './preferences.js';
import { relationWords } from './relations.js';
import { unsavedSensitive } from './unsaved.js';
import { jokes, ownWords } from './voices.js';

// What people say of themselves in passing: “在西安”, “我最讨厌苦瓜”, “奶茶戒了 改喝乌龙茶”. One in ten may be read wrongly here,
// so nothing of it is kept as it is: it waits until the user confirmed it.

// Being tired is no reason to say nothing of somebody's tea. Being sad is.
const sad = /难过|伤心|沮丧|低落|失落|心碎|心累|想哭|哭了|大哭|孤独|孤单|绝望|崩溃|\b(?:emo|sad|lonely|heartbroken)\b/i;
// Nothing is proposed from a message about something hard, whatever else it says, and nothing from a text to be written.
export function mayPropose(typed: string) {
  const input = simplified(typed.normalize('NFKC'));
  // “在西安 今天好难过” is read like “在西安，今天好难过” as well.
  const spaced = spokenPieces(input)
    .map(({ text }) => text)
    .join('，');
  return ![input, spaced].some(
    text =>
      unsavedSensitive(text) ||
      inDistress(text) ||
      soundsFinal(text) ||
      statesFeeling(text) ||
      reportsHardship(text) ||
      worksOnWriting(text) ||
      jokes.test(text) ||
      sad.test(text)
  );
}

// `asks`: it is a question. `mine`: the user is who it is about, also when 我 is left out.
export type Part = { text: string; asks: boolean; mine: boolean };
const lead =
  /^(?:对了|那个|话说|说真的|说实话|讲真|其实|不过|但是|可是|而且|然后|还有|反正|所以|因为|哎呀|[哎唉诶欸啊哦噢嗯哈靠]|我靠|宣布一下|我宣布|跟你说|告诉你|不是我|我不行|btw|momo)\s*/i;
function withoutLead(text: string) {
  let rest = text;
  for (let i = 0; i < 4; i++) rest = rest.replace(lead, '');
  return rest || text;
}
// Some type no mark at all: “晚上炖的排骨我最爱吃这个味了”. A long piece ends before 我, unless the word in front needs it:
// “我妈说我…”, “他让我…”.
const needsMe =
  /[说讲叫让给跟和与对帮陪骂夸问诉把被找约带拉送教替向从比的是像随劝逼催求等靠怪气喊请害当认于见看得道爱欢我俺]/;
const startsAnew = /^(?:[我俺]|[她他][就最也特别自己本人这辈子只]{0,5}(?:喜欢|爱))/;
function* unmarked(piece: string) {
  let from = 0;
  for (let at = 5; at < piece.length - 2; at++) {
    const before = piece[at - 1]!;
    const anew = at - from >= 7 && !needsMe.test(before) && startsAnew.test(piece.slice(at, at + 9));
    // “我最爱吃这个味了孙子嫌它咸”
    if (
      anew ||
      (piece.length > 13 && at - from >= 5 && before === '了' && /[我俺你他她它老小这那就]/.test(piece[at]!))
    ) {
      yield piece.slice(from, at);
      from = at;
    }
  }
  yield piece.slice(from);
}
const me = '(?:我(?:这个?人|自己|本人)?|俺|本人|咱)';
const family = '爸|妈|老爸|老妈|父亲|母亲';
const mySubject = new RegExp(`^${me}(?!们?(?:家|的|这|那)?(?:${relationWords}|${family}))`);
const otherSubject = new RegExp(
  `^(?:[他她它]|人家|别人|大家|[你您][^我]{0,4}(?:喜欢|爱|住|在|姓|是)|(?:我们?|俺们?|咱们?)?(?:家|的|那个|这个|新来的)?(?:${relationWords}|${family})|[小老阿大]\\p{Script=Han}(?![心时家]))`,
  'u'
);
// “昨晚我外甥改主意了”, “下班路上他说…”: who it is about comes behind the time and the place.
const whenWhere =
  /^(?:(?:大前|[昨今前那明后])(?:天|晚|早|儿)|早上|[上中下]午|傍晚|晚上|夜里|刚才|刚刚?|最近|结果|突然|忽然|后来|然后|[上这前]个?(?:周|星期|礼拜|月|阵子?|几天|两天)|(?:回[来家去]|[上放]学|[上下]班|出门|逛街|吃饭)?的?(?:路上|时候)){1,4}/;
// “要是…”, “如果…” and what follows, and what somebody is told to do.
const supposed = /^(?:要是|如果|假如|万一|假设|等我|哪天|除非|别|不要|最好|希望|但愿|想象|假装|装作|扮)/;
// “搞不懂冬天穿什么” and “啥都行” ask nothing.
const asking =
  /(?:吗|没有)$|(\p{Script=Han})不\1|(?<!不(?:懂|知道|清楚|明白|晓得).{0,12})(?:什么|(?<!不)怎么|啥|哪|谁|多少)(?!.{0,6}[都也])/u;
export function partsOf(typed: string): Part[] {
  const text = simplified(typed.normalize('NFKC'));
  const found: Part[] = [];
  let mine = true;
  let doubted = false;
  for (const { text: piece, start } of spokenPieces(text)) {
    const parts = [...unmarked(piece)];
    const asked = /^\s{0,3}\?/.test(text.slice(start + piece.length, start + piece.length + 4));
    parts.forEach((part, i) => {
      const said = withoutEnd(withoutLead(part), /[^\p{L}\p{N}]/u);
      // “给我留了一个” brings it back to the user as well.
      const who = said.replace(whenWhere, '');
      if (mySubject.test(who) || /[给送]我/.test(said)) mine = true;
      else if (otherSubject.test(said) || otherSubject.test(who)) mine = false;
      const last = i === parts.length - 1;
      found.push({ text: said, asks: (last && asked) || asking.test(said) || doubted || supposed.test(said), mine });
      doubted = supposed.test(said);
    });
  }
  return found;
}

// ── Where they live, what they are called and the color they like ─────────────────────────────────────────────
const nothing = /^[啊呀呢哈啦哦嘛呗]*$/;
const onTheWay =
  /出差|旅游|旅行|自驾|高铁|火车|飞机|航班|机场|车站|[东西南北]站|酒店|住民宿|转机|中转|路过|开会|接人|度假|过年|景点|行程|签证|待[几两一二三四五六七]天|[今明后]天.{0,2}[回走返]|[就又].{0,2}回[去来]|刚到|落地|[去来到]玩|玩[了几儿]/;
const notNow =
  /以前|之前|当年|那会|那时|小时候|曾经|的时候|想|要是|打算|计划|准备|下周|下个?月|明[天年]|将来|以后|要去|该/;
const yearsHere =
  /^(?:都|已经|快|有|也|[待住混干呆漂]了?|打工|工作|上班|上学|读书|生活|发展)*(?:[一二两三四五六七八九十几半]{1,3}|\d{1,2})(?:年|个?多?月)/;
const yearsThere = /^.{1,5}了(?:[一二两三四五六七八九十几]{1,3}|\d{1,2})年了?$/;
const worksHere =
  /^(?:一家|一个|的|那家|某家?)?.{0,12}?(?:上班|打工|工作|教书|上学|读书|读研|读博|读大[一二三四]|搬砖|送外卖|跑外卖|开车|带娃|养老|生活|定居|创业|实习|备考|考研|坐月子|休产假|开.{0,4}店|[当做](?!客|梦|东|天|核酸|检查|手术).{1,5}|画.{1,3}|写.{1,3})$/;
const weather = /^(?:今天|外面|现在)(?:(\p{Script=Han})不\1|多少度|几度|天气|.{1,4}[吗没]$)/u;
const goesOut =
  /^我?(?:要|得|等下|等会儿?|一会儿?|现在|准备|马上|这就|正要){0,3}(?:出门|出去|下楼|上班|买菜|遛|跑步|散步)/;
// “猫是我前室友的 现在在兰州” and “那是九六年 在兰州 盖楼”: where a thing is, or what was long ago.
const aboutThing = /^(?![我俺]).{1,8}(?:是|叫)|[\d零〇一二三四五六七八九十]{2,4}年(?:的时候|那会儿?)?$/;
function likelyCity(parts: readonly Part[], known: boolean) {
  const all = parts.map(({ text }) => text).join(' ');
  if (onTheWay.test(all)) return;
  for (const [i, { text, asks, mine }] of parts.entries()) {
    const after = (pattern: RegExp) => {
      const found = pattern.exec(text);
      return found ? cityAt(text.slice(found.index + found[0].length)) : undefined;
    };
    if (weather.test(cityAt(text)?.rest ?? '') && !known && parts.some(part => goesOut.test(part.text)))
      return cityAt(text)!.city;
    if (asks || notNow.test(text.slice(0, 12))) continue;
    // “我们大连这边风大”.
    const ours = after(/(?:我们|咱们|俺们)(?=.{2,8}这)/);
    if (ours && /^这(?![次趟场批回])/.test(ours.rest)) return ours.city;
    const visited = after(/(?:来|到)(?=.{2,6}[看找陪]我)/);
    if (visited && !known && /^[看找陪]我/.test(visited.rest)) return visited.city;
    if (!mine || (!/^[我俺]/.test(text) && aboutThing.test(parts[i - 1]?.text ?? ''))) continue;
    const came = after(/^(?:我|俺)?(?:搬|调)?(?:来|到|在)/);
    if (came && yearsHere.test(came.rest)) return came.city;
    const there = after(/^(?:我|俺)?(?:俩|两个|们)?(?:人|现在|目前){0,2}在/);
    if (there && (worksHere.test(there.rest) || yearsThere.test(there.rest))) return there.city;
    if (known) continue;
    const spot = after(/^(?:我|俺)?(?:人|本人|坐标|现在|目前){0,2}在/);
    if (spot && nothing.test(spot.rest)) return spot.city;
    const from = cityAt(text);
    if (from && from.rest === '的' && (!i || /[叫喊]我|^我(?:叫|是|姓)/.test(parts[i - 1]!.text))) return from.city;
  }
}

const liking =
  /^(?:(?:我|俺|本人)(?:自己)?)?(?:现在|目前|如今|一直|反正|倒|其实|还|就|也|是|改)*(?:最|更|特别|超|很|挺)?(?:喜欢|爱|偏爱|中意|迷上了?)(?:的颜色)?是?(.{1,6}?)(?:(?<=色)的(?:东西|衣服))?$/;
const favorite = /^(?:[这那]个?(?:才|就|也)?是)?(?:我|俺)(?:现在|这辈子)?最(?:喜欢|爱)的?(?:颜色|色)/;
const thisShade = /^(?:我|俺)?(?:就|最)+(?:喜欢|爱)这个?种?颜?色了?$/;
// The color that a piece ends with: “床单是雾蓝的”.
function lastColor(text: string) {
  const words = withoutEnd(text.replace(/(?<=[蓝绿紫灰棕色])的.{1,4}$/, ''), /[的了啊呀吧呢]/);
  for (let size = Math.min(5, words.length); size > 1; size--) {
    const color = likelyColor(words.slice(-size));
    if (color) return color;
  }
}
// “以后换成青色吧”, with one on record: it waits as the new one. “头像换成青色” is about a thing, and so is every other message
// that does not speak of a color they like.
const changesTo =
  /^(?:我|俺|那就?|以后|从今以后|今后|现在|还是|就|想|要|给我|把?它|颜色){0,5}[换改](?:成|为|到)?(.{1,6}?)(?:吧|了|好了|算了|得了)?$/;
const ofColor = /颜色|最?(?:喜欢|爱)|看腻|腻了|不喜欢/;
// “还是靛青好看”, once they have gone off the one on record. Without that it may be about a curtain. What is good about it may be
// said in any short word: “大方”, “百搭”.
const prefersNow = /^(?:我|俺|那|我?觉得|现在){0,3}(?:还是|现在看)(.{3,8})$/;
function preferred(text: string) {
  const said = prefersNow.exec(text)?.[1] ?? '';
  for (let size = Math.min(5, said.length - 1); size > 1; size--) {
    const color = said.length - size < 5 && likelyColor(said.slice(0, size));
    if (color) return color;
  }
}
const goneOff = /不|没(?:那么|以前)|腻|反胃|想吐|够|讨厌|烦/;
// “以后我啥都买黑的”
const alwaysBuys =
  /^(?:往后|以后|今后|从今往后|从现在起|现在|我|俺){1,3}(?:啥|什么|衣服|东西)?都只?(?:买|穿|用|要|选|挑)(.{1,5})$/;
function turnsTo(parts: readonly Part[], current: string) {
  const stem = simplified(current).replace(/色$/, '').slice(-1);
  const found = parts.findLast(
    ({ text, asks, mine }) => mine && !asks && [changesTo, prefersNow, alwaysBuys].some(rule => rule.test(text))
  );
  if (!found) return;
  const others = parts.filter(one => one !== found);
  const left = others.some(({ text, mine }) => mine && text.includes(stem) && goneOff.test(text));
  const about = others.some(({ text }) => ofColor.test(text));
  const [change] = [changesTo.exec(found.text)?.[1] ?? ''];
  if (change) {
    if (others.length && !about) return;
    const value = withoutEnd(change, /[了啊呀呢哈啦嘛的]/);
    return value.length > 1 ? likelyColor(value) : undefined;
  }
  const value = alwaysBuys.exec(found.text)?.[1];
  if (value) return value.length > 1 ? likelyColor(withoutEnd(value, /[了啊呀呢哈啦嘛]/)) : undefined;
  return left ? preferred(found.text) : undefined;
}
const inEnglish = /\b[a-z]{2,15}(?: [a-z]{2,15})? is my fav(?:ou?rite)? colou?r\b/i;
function likelyShade(parts: readonly Part[]) {
  const foreign = parts.map(({ text }) => inEnglish.exec(text)?.[0]).find(Boolean);
  const named = foreign && (colorStatement(foreign) ?? colorStatement(foreign.replace(/^\S+ /, '')));
  if (named && !named.negative) return named.color;
  for (const [i, { text, asks, mine }] of parts.entries()) {
    if (asks) continue;
    if (favorite.test(text) && i && !parts[i - 1]!.asks && /色[啊呀了嘿哈]*$/.test(text)) {
      const color = lastColor(parts[i - 1]!.text);
      if (color) return color;
    }
    // “鹅黄真好看 我最喜欢这个颜色”.
    const shown = mine && i && thisShade.test(text) ? parts[i - 1]!.text : '';
    for (let size = Math.min(4, shown.length); size > 1; size--) {
      const color = likelyColor(shown.slice(0, size));
      if (color) return color;
    }
    const found = mine && liking.exec(text)?.[1];
    if (!found || !/^(?:我|俺|本人)|现在|最|还是/.test(text)) continue;
    const value = withoutEnd(found, /[了啊呀呢哈啦嘛]/);
    // “我喜欢蓝” is half a sentence. “蓝的” and “蓝色” are a color.
    const color = value.length > 1 && likelyColor(value);
    if (color) return color;
  }
}

// “打错了 是苓 茯苓的苓 阿苓” right after “叫我阿玲”, and “三点水的沐 不是木”.
const mistyped = /(?:打|写|说|拼|搞|弄)错|不是/;
function respelledName(parts: readonly Part[], name: string) {
  const all = parts.map(({ text }) => text).join(' ');
  if (!mistyped.test(all) || new RegExp(relationWords).test(all)) return;
  const shown = parts.flatMap(({ text }) => /^.{1,5}的(\p{Script=Han})$/u.exec(text)?.[1] ?? []);
  for (const char of shown) {
    const other = parts.map(({ text }) => /^不是(\p{Script=Han})$/u.exec(text)?.[1]).find(Boolean);
    if (other && name.includes(other)) return name.replace(other, char);
    const whole = parts.find(
      ({ text }) => text.length === name.length && text.length > 1 && !/^[是不就叫应]/.test(text) && text.includes(char)
    )?.text;
    if (whole) return whole;
  }
}

type Current = {
  name?: string | null | undefined;
  city?: string | null | undefined;
  color?: string | null | undefined;
};
// What waits of a typed message besides the facts that are kept at once. `current`: what is on record.
export function likelyFacts(typed: string, at: Date, current: Current = {}): Proposal[] {
  if (!mayPropose(typed)) return [];
  const own = ownWords(typed);
  const parts = partsOf(own);
  const kept = proposals(typed, at, current.color, undefined, current.city, undefined, current.name);
  // What they have gone off ends at once, and what they like now may still wait.
  const sure = new Set(kept.filter(fact => fact.value && !inDoubt(fact, typed, current)).map(({ key }) => key));
  const name = current.name ? respelledName(parts, simplified(current.name)) : undefined;
  const found = new Map<Proposal['key'], string | undefined>([
    ['city', likelyCity(parts, !!current.city)],
    ['color', likelyShade(parts) ?? (current.color ? turnsTo(parts, current.color) : undefined)],
    ['name', name && asWritten(typed, name)]
  ]);
  for (const { key, value } of [
    // Said plainly, after somebody else came up: “我是配音演员 天天念台词 我叫小雨”.
    ...statedFacts(own, at),
    ...kept.filter(fact => inDoubt(fact, typed, current))
  ])
    if (value && found.has(key)) found.set(key, value);
  return [...found].flatMap(([key, value]) =>
    !value ||
    sure.has(key) ||
    (key !== 'preference' && simplified(value) === simplified(current[key as keyof Current] ?? ''))
      ? []
      : [{ key, value, ends: null }]
  );
}
