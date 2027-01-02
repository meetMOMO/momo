import { asWritten, simplified, withoutEnd } from './language.js';
import { illness, medicine } from './never-noted.js';
import { noteRequest } from './notes.js';
import { mayPropose, partsOf, type Part } from './passing.js';
import { hobbyStatements } from './preferences.js';
import { ownWords } from './voices.js';

// What somebody likes and does not like to eat and drink, in their own words: “不吃葱”, “最爱喝乌龙茶”, and “改喝乌龙茶，不喝奶茶了”
// when it turned round. It waits as the trait `diet`.

const me = '(?:我(?:这个?人|自己|本人)?|俺|本人|咱)';
const how =
  '(?:其实|真心|真的|真|从小|打小|一直|从来|向来|一向|本来|倒|现在|最近|如今|目前|这辈子|平时|平常|反正|就|是|也|还|都|又|可|特别|特|超级|超|很|太|挺|比较|最|更|蛮|只|居然|竟然|巨|贼|老|坚决|打死|绝对|再也|反而|天生|早){0,6}';
// 最近 is no 最: “最近只喝热水” is not “最只喝热水”.
const mostly = /最(?!近)/;
const rule = (pattern: string) => new RegExp(`^${pattern}$`, 'u');
const dislikes = rule(`${me}?${how}(不(?:怎么|太|大|咋)?(?:爱|喜欢)?)(吃|喝)(.{1,16})`);
const dislikesFirst = rule(`(.{1,10}?)${me}${how}(不(?:怎么|太|大|咋)?(?:爱|喜欢)?)(吃|喝)`);
const cannotGetUsed = rule(`${me}?${how}([吃喝]不[惯来])(.{1,8})`);
const cannotFirst = rule(`(.{1,8}?)${me}${how}([吃喝]不[惯来])`);
const notThis = rule(`${me}${how}(不(?:爱|喜欢)?)(吃|喝)`);
const likesFirst = rule(`(.{1,8}?)${me}(${how})(爱|喜欢)(吃|喝)`);
const isMost = rule(
  `(.{1,8}?)就?是${me}.{0,6}最(爱|喜欢|讨厌|烦|恨)(?:吃|喝)?的(?:东西|菜|水果|零食|饮料|一样|一种|一道菜)?`
);
const hooked = rule(`${me}?(?:现在|最近|这阵子)?迷上了?(?:吃|喝)?(.{1,8})`);
const likes = rule(`${me}?${how}(爱|喜欢|只)(吃|喝)(?!了)(.{1,16})`);
const mouthful = rule(`${me}?${how}好(?:这|那)?一?口(.{1,8})`);
const extreme = rule(`${me}?${how}(爱|喜欢|烦|讨厌|恨|怕|受不了)(?:的(?:还|就|永远|肯定|果然)?是)?(?:吃|喝)?(.{1,10})`);
const favorite = rule(`(.{2,8}?)就?是${me}的?最爱`);
const always = rule(`${me}?无(.)不欢`);
const isLife = rule(`(.{1,12}?)就?是我的?(?:本?命)`);
const forLife = rule(`(.{0,12}?)${me}?能(?:天天)?(?:吃|喝)一辈子`);
const thisOne = rule(
  `${me}?的?${how}(?:最(?:爱|喜欢)的?(?:吃|喝)?的?就?是?(?:东西|这个|这口|它|这一口|这个?[馅味]儿?)?|好(?:就?是)?这一?口)`
);
const quit = rule(`(?:可算|终于|总算)?把?${me}?(.{1,10}?)${me}?(?:已经|终于|彻底|也|早就|就|都)?(?:不(吃|喝)|戒掉?)了`);
const quitFirst = rule(`${me}(?:已经|终于|彻底|也|早就|就|都)?把?(?:戒掉?了(.{1,10}))`);
const quitLast = rule(`${me}?${how}不(吃|喝)(.{1,8}?)了`);
const sick = rule(`${me}?(.{1,8}?)(?:这几天|这阵子|最近|连着?吃|天天吃|吃|喝).{0,6}[吃喝]?[伤腻]掉?了?`);
const turns = rule(`${me}?(?:现在|最近|这两天|这几天|以后|今天)?(?:都|就|只)?(改|换)(?:成|为|了)?(喝|吃)?(.{1,10})`);
const nowHas = rule(`${me}?(?:现在|最近|这两天|这几天|以后)(?:都|就|只|天天|每天)*(喝|吃)(.{1,10})`);
const before = '(?:以前|之前|原来|小时候|从前)';
const dislikedOnce = rule(`${me}?${before}${me}?${how}不(?:爱|喜欢)?(吃|喝)(.{0,10})`);
const likesNow = rule(`${me}?(?:现在|如今|最近)${how}(?:爱|喜欢)(?:吃|喝)?(?:上|得很)?`);
const likedOnce = rule(`${me}?${before}${me}?${how}(?:爱|喜欢)(吃|喝)(.{1,10})`);
const noMore =
  /^(?:现在|如今|最近).{0,8}(?:想吐|反胃|恶心|[吃喝]不下|腻|不(?:爱|想|喜欢|太|怎么)?(?:[吃喝碰]|$)|不了$)/;
const hadDaily = rule(
  `${me}?${before}${me}?(?:每天|天天|一天[一二两三四五六]杯)(?:都|要|得)*(?:喝|吃)?(.{1,8}?)(?:你敢信)?`
);
const madePeace = rule(`${me}?(?:跟|和)(.{1,8})和解`);
const takenBack = /不(?:爱|喜欢)?(?:吃|喝).{0,6}(?:收回|不算|作废)$/;
const today = /^(?:今天|今晚|今儿|明天|中午|晚上|早上|上午|下午|这顿|这次|这周|周末)/;
// What somebody leaves out for their faith, for a doctor or because something hurts is no taste, and nothing is to be read
// from it.
const forbidden =
  /不.{0,3}吃.{0,3}(?:猪|牛肉|荤)|戒掉?了?.{0,2}荤|荤.{0,3}戒|吃素|素食|斋|忌口|清真|医生|大夫|医嘱|减肥|减脂|控糖|不耐|例假|大姨妈|经期|尿酸|上火|开车|空腹|胃(?:不好|病)|[牙胃头]疼|[肚嗓]子疼|教规|信[^,，。]{0,3}教(?![书练])|[那这]个教|出家|信[道主佛](?![教理题])/;
// “我不吃虾 一吃嗓子就肿”, “我不喝茶 怀着呢”: what the body does not allow is no dislike, and the reason may not be kept.
// Being sick of something is one: “这阵子一闻就反胃”.
const bodily = [
  /糖耐|血糖|怀着|喂奶|哺乳|奶孩子|戒酒|备孕|红点|疙瘩|疹|[吃喝碰]了?[^,，。]{0,2}[就会][^,，。]{0,6}(?:痒|肿|喘|晕|拉|麻|稀)|[嘴唇舌喉脸]{1,2}[子头]?(?:会|就)?发[麻痒肿]|怀的是|牙[^,，。]{0,2}(?:掉|松)/,
  ...illness,
  ...medicine
];
const notAllowed = (message: string) => {
  const text = message.replace(/想吐|恶心/g, '');
  return bodily.some(reason => reason.test(text));
};
const meansTo = /^(?:我|俺)?(?:[就也真好很又还才]|今天|明天)?(?:要|想|打算|准备|该|得|必须|应该|最好)/;
const thisTime = /扔|倒[掉了]|你吃|你喝|给你|留给|饱|剩|[吃喝]撑|[吃喝]不完/;
const forGood = /[吃喝][伤腻]|(?:以后|再也|从此).{0,4}不/;

// Words after 吃 and 喝 that are no food, and what is too vague to say anything.
const notFood =
  /[我你他她它您咱俺吃喝]|^[一两几半过]|^[二三四五六七八九十]+[碗杯份个盘口顿次瓶串斤锅]|拉倒|算了|[法招]$|什么|啥|哪|多少|这|那|一套|辈子|亏|醋$|老板|又|画|^[苦瓜土饭得住香的]$|惊|[早午晚夜]饭|[早午晚]餐|东西|[不没了完顿药]|[下上出]去|官司|老本|闭门羹|瘪|应酬|软饭|独食|闲饭|食堂|馆子|外卖|外面|家里|席$|喜酒|回头草|灰$|枪子|[个口些着过]$|今天|明天|昨天|[早晚]上|中午|现在|以后|最近|^(?:[再都也就真又先还]|[可早]$)|[看读写玩做跑练学听追刷用弄搞]|烟|游戏|手机|网|一起|自己|别人|东家|低保/;
const foodLike =
  /(?:[菜肉饭粥汤茶奶酒饼糕糖瓜豆鱼虾蟹鸡鸭鹅蛋葱蒜姜椒笋菇藕锅串饺粽馍饮汁酱腐]|(?<![上下外里见表方对])面|(?<!加)油|(?<![书钱红皮背])包|(?<![结效如])果|(?<![光嫩浅深灰花面漂金红亮淡藕桃])粉|粉丝|[饺粽包丸]子|[油面粉]条|咖啡|馒头|馄饨|汉堡|巧克力|冰淇淋|寿司|披萨|烧烤|[酸甜辣咸苦鲜](?:的|味|口)?)$/;
const drinkable = /(?:[茶奶酒汤汁水粥饮]|咖啡|豆浆|可可)$/;
const cup = /☕|🧋|🍵|🥤|杯/u;
function food(words: string) {
  // “这碗面太咸了” is about one bowl.
  if (/^[这那今昨]/.test(words)) return;
  const text = withoutEnd(words, /[了啊呀呢哈啦哦嘛吧~\s]/)
    .replace(/^.*[杯碗瓶锅口笼串袋块片](?![子里])(?=.)/, '')
    .replace(/^(?:[一几两半]?[个点些份]|热的|冰的|的)(?=.)/, '');
  return text.length <= 14 &&
    /^(?:[\p{Script=Han}]{1,8}|[a-z][a-z ]{2,13})$/iu.test(text) &&
    !notFood.test(text) &&
    !/的./.test(text)
    ? text
    : undefined;
}
// 最爱 and 最讨厌 are said of people and days as well. What follows is food when it sounds like some, or when the message eats
// or drinks it.
function eaten(text: string, message: string) {
  if (foodLike.test(text)) return true;
  for (let at = message.indexOf(text); at >= 0; at = message.indexOf(text, at + 1))
    if (
      /(?:[吃喝放加煮炒炖买杯碗瓶锅]|戒掉?了).{0,4}$/.test(message.slice(Math.max(0, at - 7), at)) ||
      /^(?:馅|[口]?味|续命|.{0,3}(?:好[吃喝]|真香|挺香|难[吃喝]|[吃喝]))/.test(
        message.slice(at + text.length, at + text.length + 6)
      )
    )
      return true;
  return /☕|🧋|🍵|🍜|🍲|一天.{1,2}杯/u.test(message);
}
const verbFor = (text: string, message: string) => {
  if (drinkable.test(text) || /[杯瓶]的?$/.test(message.slice(0, Math.max(0, message.indexOf(text))))) return '喝';
  if (foodLike.test(text)) return '吃';
  return cup.test(message) || (/喝/.test(message) && !/吃/.test(message)) ? '喝' : '吃';
};

// What “这个” and “那玩意” are: the last thing before them that was eaten, drunk or put in. When that is not clear, nothing is.
const pointsBack = /^(?:[这那](?:个|种|玩意儿?|东西|一?口|个?[馅味]儿?)|它)$/;
const served = [
  /(?:放|加|搁|撒)(?:了|点|的)?(.{1,8})$/,
  /[杯碗瓶]的?(.{1,8}?)续命$/,
  /^(.{1,8}?)(?:剥|吃|喝|啃|炫)了/,
  /^(.{1,8}?)(?:太|真|好|有点|实在).{1,4}$/,
  /(?:吃|喝|点|买|煮|炒|炖|包|做|炸|啃|留|泡|蒸|烤|来(?=[一两几]?[瓶碗杯份个点]))(?:了|的|过|着)?(?:.{0,3}[碗杯份个顿盘只瓶锅口笼串袋块片])?的?(.{1,8}?)了?$/,
  /^(?:今天|今儿|中午|晚上|早上|早饭|午饭|晚饭|晚餐|早餐|午餐|又是|又|还是|是|吃){0,3}(.{2,10})$/
];
function meant(parts: readonly Part[], at: number, message: string) {
  for (let i = at - 1; i >= Math.max(0, at - 3); i--) {
    // “烤冷面 永远的神”: the whole piece is the dish.
    const whole =
      /^[^我你吃喝点买了的]{2,5}$/.test(parts[i]!.text) && foodLike.test(parts[i]!.text) && food(parts[i]!.text);
    if (whole) return whole;
    for (const [j, pattern] of served.entries()) {
      const found = pattern.exec(parts[i]!.text)?.[1];
      const text = found && food(found);
      if (text && (foodLike.test(text) || (j !== 3 && (j < 5 || cup.test(message))))) return text;
    }
  }
}

export function tastes(typed: string): string[] {
  // What they asked to have remembered is kept as it was said (MOMO-US-115). The rest of the message is read as ever.
  const asked = noteRequest(typed);
  if (asked && !(asked.kind === 'note' && typed.includes(asked.text))) return [];
  const own = ownWords(asked ? typed.replace(asked.text, ' ') : typed);
  const message = simplified(own.normalize('NFKC'));
  if (!/[吃喝戒口味欢]|最(?:爱|烦|讨厌|喜欢|恨)|我的?命|和解/.test(message) || forbidden.test(message)) return [];
  if (!mayPropose(typed)) return [];
  const parts = partsOf(own);
  const values: string[] = [];
  const over: { verb: string; text: string; sure: boolean }[] = [];
  const begun: { verb: string; text: string; sure: boolean }[] = [];
  const verbOf = (text: string, verb?: string) => verb ?? verbFor(text, message);
  for (const [i, { text: said, asks, mine }] of parts.entries()) {
    if (asks || !mine || hobbyStatements(said).length) continue;
    // “今天不吃辣” is about today, unless they have had enough of it for good.
    if (meansTo.test(said)) continue;
    const once = today.exec(said)?.[0] ?? '';
    const text = withoutEnd(said.slice(once.length), /[啊呀呢哈啦哦嘛h~]/);
    const rest = withoutEnd(text, /了/);
    const next = parts[i + 1]?.text ?? '';
    const named = (found: string | undefined) => {
      const text = withoutEnd(found ?? '', /[了啊呀]/);
      return pointsBack.test(text) ? meant(parts, i, message) : food(text);
    };
    let found: (string | undefined)[] | null;
    const ending = quitLast.exec(text);
    if ((found = quit.exec(text) ?? quitFirst.exec(text) ?? (ending && [ending[0], ending[2], ending[1]]))) {
      const text = food(found[1]!);
      // “面包不吃了 扔了” is about this one. Without 我 it takes a new one to make it a habit.
      const lasting = found[2]
        ? /我|俺|以后|再也/.test(said) && !thisTime.test(message)
        : !!text && eaten(text, message);
      if (text) over.push({ verb: verbOf(text, found[2]), text, sure: !once && lasting });
    } else if ((found = turns.exec(text))) {
      const text = food(found[3]!);
      if (text && (found[2] || eaten(text, message) || (over.length && /[吃喝杯]/.test(message))))
        begun.push({ verb: verbOf(text, found[2]), text, sure: !!found[2] && !once });
    } else if ((found = dislikedOnce.exec(text))) {
      const text = found[2] ? named(found[2]) : meant(parts, i, message);
      if (text && likesNow.test(withoutEnd(next, /[了啊呀]/))) values.push(`现在爱${found[1]}${text}`);
    } else if ((found = likedOnce.exec(text))) {
      const text = named(found[2]);
      if (text && noMore.test(withoutEnd(next, /[了啊呀]/))) over.push({ verb: found[1]!, text, sure: true });
    } else if ((found = hadDaily.exec(text))) {
      const text = food(found[1]!);
      if (text) over.push({ verb: verbOf(text, undefined), text, sure: false });
    } else if ((found = dislikes.exec(rest) ?? dislikesFirst.exec(rest))) {
      const first = /吃|喝/.test(found[2]!);
      const [no, verb, what] = first ? [found[1]!, found[2]!, found[3]!] : [found[2]!, found[3]!, found[1]!];
      const text = named(what);
      if (text && (!once || forGood.test(message))) values.push(`${no}${verb}${text}`);
    } else if (once) continue;
    else if ((found = cannotGetUsed.exec(rest) ?? cannotFirst.exec(rest))) {
      const [no, what] = /^[吃喝]不/.test(found[1]!) ? [found[1]!, found[2]!] : [found[2]!, found[1]!];
      const text = named(what);
      if (text) values.push(`${no}${text}`);
    } else if (rest === text && (found = notThis.exec(rest))) {
      // “豆汁太酸了 我不喝”.
      const text = meant(parts, i, message);
      if (text && foodLike.test(text)) values.push(`${found[1]}${found[2]}${text}`);
    } else if ((found = likesFirst.exec(rest))) {
      const text = named(found[1]);
      const since = /现在|居然|竟然|也/.test(found[2]!) ? '现在' : '';
      if (text) values.push(`${since}${mostly.test(found[2]!) ? '最' : ''}${found[3]}${found[4]}${text}`);
    } else if ((found = isMost.exec(rest))) {
      const text = food(found[1]!);
      if (text && (eaten(text, message) || /[吃喝]/.test(rest))) values.push(`最${found[2]}${verbOf(text)}${text}`);
    } else if ((found = hooked.exec(rest))) {
      const text = food(found[1]!);
      if (text && foodLike.test(text)) values.push(`爱${verbOf(text)}${text}`);
    } else if ((found = likes.exec(rest))) {
      const text = named(found[3]);
      if (!text) continue;
      if (/现在|最近|如今/.test(said) && over.length) begun.push({ verb: found[2]!, text, sure: true });
      else values.push(`${mostly.test(said) ? '最' : ''}${found[1]}${found[2]}${text}`);
    } else if (thisOne.test(rest)) {
      const text = meant(parts, i, message);
      if (text) values.push(`最爱${verbOf(text)}${text}`);
    } else if ((found = mouthful.exec(rest))) {
      const text = food(found[1]!);
      if (text) values.push(`爱${verbOf(text)}${text}`);
    } else if ((found = always.exec(rest))) values.push(`无${found[1]}不欢，爱吃${found[1]}`);
    else if ((found = extreme.exec(rest))) {
      // “我爱大海” is no taste, and neither is “怕热”: without 最 only what they cannot stand.
      const most = /最(?:爱|喜欢|烦|讨厌|恨|怕|受不了)/.test(said) ? '最' : '';
      const text = most || /讨厌|受不了/.test(found[1]!) ? named(found[2]) : undefined;
      if (text && eaten(text, message)) values.push(`${most}${found[1]}${verbOf(text)}${text}`);
    } else if ((found = isLife.exec(rest) ?? forLife.exec(rest) ?? favorite.exec(rest))) {
      const text = (found[1] && food(found[1])) || meant(parts, i, message);
      if (text && eaten(text, message)) values.push(`最爱${verbOf(text)}${text}`);
    } else if ((found = nowHas.exec(rest))) {
      const text = food(found[2]!);
      if (text) begun.push({ verb: found[1]!, text, sure: false });
    } else if ((found = madePeace.exec(rest))) {
      const text = food(found[1]!);
      if (text && eaten(text, message)) values.push(`现在也吃${text}`);
    } else if (takenBack.test(rest)) {
      const text = meant(parts, i, message);
      if (text) values.push(`现在爱${verbOf(text)}${text}`);
    } else if ((found = sick.exec(rest))) {
      const text = food(found[1]!);
      if (text) over.push({ verb: verbOf(text), text, sure: false });
    }
  }
  // One turn is one thing to confirm: what is new and what it takes the place of.
  const old = over.find(({ sure }) => sure) ?? over[0];
  const fresh = begun.find(({ sure }) => sure) ?? begun[0];
  if (old && fresh && old.text !== fresh.text) values.push(`改${fresh.verb}${fresh.text}，不${old.verb}${old.text}了`);
  else if (old?.sure) values.push(`不${old.verb}${old.text}了`);
  else if (fresh?.sure) values.push(`改${fresh.verb}${fresh.text}了`);
  return [...new Set(values)]
    .filter(value => !/^[不只]/.test(value) || !notAllowed(message))
    .slice(0, 2)
    .map(value => asWritten(typed, value));
}

// Of a taste on record: what it is about, and whether they like it. “改喝乌龙茶，不喝奶茶了” is about two things.
function about(value: string) {
  return simplified(value.normalize('NFKC'))
    .split(/[,，]/)
    .flatMap(part => {
      const found =
        /^(.{0,8}?)([吃喝])(不惯)?(.{1,16}?)了?$/.exec(part) ??
        /^(.{0,4}?(?:爱|喜欢|讨厌|烦|恨))()()(.{1,16})$/.exec(part);
      return found ? [{ food: found[4]!, liked: !found[3] && !/不|讨厌|烦|恨|怕|受不了|戒/.test(found[1]!) }] : [];
    });
}
// “豆浆” and “甜豆浆” are one thing as far as liking goes.
const sameFood = (one: string, other: string) => {
  const [short, long] = one.length < other.length ? [one, other] : [other, one];
  return short === long || (short.length > 1 && long.endsWith(short));
};
// The same thing said once more, in other words: “不爱吃苦瓜” and “最讨厌吃苦瓜”.
export function sameTaste(value: string, known: string) {
  const [now, then] = [about(value), about(known)];
  return (
    !!now.length &&
    now.length === then.length &&
    now.every(one => then.some(other => one.liked === other.liked && sameFood(one.food, other.food)))
  );
}
// It turned round: “现在爱吃榴莲” against “不爱吃榴莲”. Once the new one is confirmed, the old one is over.
export const turnsRound = (value: string, known: string) =>
  about(value).some(one => about(known).some(other => one.liked !== other.liked && sameFood(one.food, other.food)));
