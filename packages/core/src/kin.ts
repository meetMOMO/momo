import type { RelationType } from '@meetmomo/momo-contract';
import { asWritten, simplified, withoutEnd, type ReplyLanguage } from './language.js';
import { declaredName, inNames, surname } from './names.js';
import { mayPropose, partsOf, type Part } from './passing.js';
import { canonicalColor, likelyColor } from './preferences.js';
import { relationOf, relationWords } from './relations.js';
import type { PersonClaim } from './understanding.js';
import { ownWords } from './voices.js';

// The people and pets somebody names in passing: “新来的室友叫宋萌”, “海苔是我家狗”, “和同事小唐吃饭”. What the relation is must be
// said. From a name alone nothing is known of who it is.

const ours = '(?:我们?|俺们?|咱们?)(?:家的?|的|那个|这个|最好的|那|(?:大学|高中|初中)(?!同学))?';
const newHere = '(?:我们|咱们)?.{0,3}新来(?:的|了?一?个)';
const parents = '妈妈?|老妈|母亲|爸爸?|老爸|父亲';
const pets = '(?:小|老)?(?:猫咪?|狗狗|狗子|狗|兔子|仓鼠|鹦鹉|乌龟)';
const word = '[\\p{Script=Han}]{1,4}|[A-Z][a-zA-Z]{1,14}';
const named = new RegExp(
  `^(${ours}|那个|这个|${newHere})?(${relationWords}|${pets})(?:名字|小名|大名)?(?:就?[叫是]做?|名叫)?\\s?(${word})$`,
  'u'
);
const says = new RegExp(
  `^(?:${ours}|那个|这个|${newHere})?(?:${relationWords}|${pets})(?:名字|小名|大名|(?:名字)?[叫]|名叫|(?:小名|大名)叫)`
);
const isNamed = new RegExp(`^(?:${ours}|新来的)(${relationWords})就?是([\\p{Script=Han}]{2,30})$`, 'u');
const petIs = new RegExp(`^(${word})就?是(?:我们?|俺)(?:家|养|捡|领养)?的?(?:那只)?(${pets})$`, 'u');
const personIs = new RegExp(`^(?:.{1,8}的)?(${word})就?是(${ours})(${relationWords})$`, 'u');
const familyName = new RegExp(`^(?:${ours})(${relationWords})姓\\p{Script=Han}{1,2}$`, 'u');
// “我同事”, and “我大连那个同学” with something to know them by.
const justRelation = new RegExp(`^(?:就?是)?(${ours})(?:\\p{Script=Han}{0,4}那个)?(${relationWords})(?:嘛|啊)?$`, 'u');
const spokenOf = /(?:说过|提过|提到过|讲过|记得)(.{1,4}?)(?:没有?|吗|吧|不)?$/;
// “我们石店长” has the name in front.
const titled =
  /(?:我们|咱们|俺们)(?:科室?|组里?|店里?|公司|部门|单位|班)?((?!的|新|老|女|男|副|大|小|原|前|各|这|那|个|位)\p{Script=Han}(?:护士长|店长|站长|组长|经理|主任|主管|总监|老师|老板))(?!的)/u;
const beside = new RegExp(
  `(?:^|约了?|今[天晚]|昨[天晚]|明[天晚]|刚才?|晚上|中午|下午|早上|[和跟与陪带找帮被是]|有个|(${ours})|那个|新来的)(${relationWords}|${parents})(?!的|们)`,
  'gu'
);

// More that are in names and seldom elsewhere, and surnames that the list for the user's own name can do without.
const inNamesToo =
  '穆裴佟童卓温简管牟涂左辛桑池芮卞滕邬甄郎易古连岑盛霍仇戚饶瞿桂向蒲纪尚闻翟裘宗宣郁吉荀曲封储靳巫焦甘厉祖符景詹幸屠蒙申晏柴艾欧文匡巩' +
  '满圆宝禾芹勇军倩蓓莎珍贞莺媛瑗瑛佩秀娇慧巧惠荣贵祥钧冠榕舒雁筠柔霭枝纨仪荔滢馥筱翠昭嫦姣颦芬芳蝉廷邦骏骁崇煊焕炜炎焱烨钰锦霏雯霁霄';
const inName = (char: string) => inNames.includes(char) || inNamesToo.includes(char);
// What children and pets are called, twice: 豆豆, 果果.
const nicknames = '乐豆毛壮果甜萌贝丫苗朵米麦奇皮';
// “我女儿甜甜地笑了”, “我儿子壮壮的” say how somebody is.
const describes = /^(?:\p{Script=Han}{2}地|([乐毛壮甜萌皮奇圆满])\1[的一])/u;
const surnamed = new RegExp(`^${surname}$`);
const notNames =
  /^(?:小[一二三心声时孩区学说伙狗猫事气题组会型费半概家朋吃睡喝跑哭笑病感道路雨雪镇城店票饭菜费]|老[师板婆公家是人外二早想实远年乡爸妈弟妹样早大]|大[一二三四家人学概姐哥半早晚小事老夜部约多会爷妈伯婶叔姨雨雪门楼]|阿姨|天天|常常|刚刚|偏偏|爸爸|妈妈|哥哥|姐姐|弟弟|妹妹|爷爷|奶奶|宝宝|慢慢|好好|往往|明明|渐渐|悄悄|人人|个个|谢谢|看看|想想|说说|走走|玩玩|聊聊|等等|试试|问问|听听|统统|白白|久久|默默|经常|安静|高兴|方便|一直|今天|安排|马上|温柔|任何|曾经|应该|时常|程序|单身|关系|成天|冷静|大[方班]|(\p{Script=Han})\1(\p{Script=Han})\2)/u;
const follows =
  /^(?:$|[在说讲叫约从来去给跟和与今明昨周下上又也刚要想是才还把被总天拉请带住爱喜最就都让有没不开考搬借教帮陪问换加入推分退催劝夸骂养学一二三四五六七八九十的煮做跑结生发送找打看吃喝回到会正真已可能过，]|\d)/;
// Who is named at the start of these words. Two characters after a relation are often what the person does: “同事辞职了”. So
// they have to look like a name: 小唐, 雯雯, 孟姐, or characters that names are made of.
function nameAt(rest: string): string | undefined {
  const latin = /^\s?([A-Z][a-z]{1,11})(?![a-z])/.exec(rest)?.[1];
  if (latin) return latin;
  if (notNames.test(rest)) return;
  // “阿坤” is nothing else. “偷偷”, “小聚”, “老玩” and “大发” are, so there the character has to be one of names.
  if (/^阿\p{Script=Han}/u.test(rest)) return rest.slice(0, 2);
  const twice = /^(\p{Script=Han})\1/u.exec(rest)?.[1];
  if (describes.test(rest)) return;
  if (twice && (inName(twice) || nicknames.includes(twice) || (rest.length === 2 && !/[哈嘿嘻呵哇]/.test(twice))))
    return rest.slice(0, 2);
  if (/^[小老大]/.test(rest) && rest[1] && (surnamed.test(rest[1]) || inName(rest[1]))) return rest.slice(0, 2);
  const honored = rest.slice(0, 2);
  if (/^.[哥姐总工叔姨]$/.test(honored) && surnamed.test(honored[0]!)) return honored;
  for (const size of [3, 2]) {
    const name = rest.slice(0, size);
    if (name.length < size || !follows.test(rest.slice(size))) continue;
    const given = [...(surnamed.test(name[0]!) ? name.slice(1) : name)];
    if (size === 3 && !surnamed.test(name[0]!)) continue;
    if (given.every(inName)) return name;
  }
}
const wholeName = (text: string) => nameAt(text) === text;
// After 叫 any name will do, as long as 叫 does not mean to order or to call for something.
const afterCalled = (name: string) =>
  !/^[是叫的得在了我他她你]|[了的吗呢吧啊]$|^(?:什么|啥|个|不|谁)/.test(name) && declaredName(`我叫${name}`) === name;
// “是晓晴 晴天的晴”: the name is spelled out behind it.
function spelled(words: string, next = '') {
  for (const size of [2, 3]) {
    const name = words.slice(0, size);
    const char = /^.{1,4}的(.)/u.exec(words.slice(size) || next)?.[1];
    if (char && name.length === size && name.includes(char)) return name;
  }
}

const likesColor = /^(?:自己|本人|这辈子|就|最|也|特别|特|一直|还|是|只|超){0,4}(?:喜欢|爱|偏爱)穿?(.{1,20})$/;
// Of a parent only a color with a name of its own, as the validator has it.
function shade(words: string, parent: boolean) {
  const value = /^(.{1,4}色)(?:的|衣服|系|裙|$)/.exec(words)?.[1] ?? withoutEnd(words, /[的了啊呢]/);
  const color = value.length > 1 || words.length > 1 ? likelyColor(value) : undefined;
  return color && (!parent || canonicalColor(value)) ? value : undefined;
}

// “我闺女叫豆豆六岁”: how old she is stands right behind the name.
const age = /(?:今年|今天|才|刚|快|都|已经){0,2}(?:\d{1,2}|[一二两三四五六七八九十]{1,3})(?:岁半?|个多?月)了?$/;

type Found = { title: string; relation: RelationType; name?: string; color?: string };
// “店里那个孩子小唐” is a young colleague. Who speaks of their own says 我, or does something with them: “带孩子豆豆去公园”.
const young = /^(?:孩子|娃娃?|宝宝)$/;
const withThem = /^[和跟与陪带找帮]/;
const someChild = /小孩|[个那这]孩|有个|[来了]个|学生|班|邻居|亲戚|同事|朋友|人家|别人/;
// Somebody who shares a relation with others is known by both: 同事小唐. There is one 老公, and hardly more than one 闺女.
const ofOne: ReadonlySet<RelationType> = new Set([
  'partner',
  'child',
  'sibling',
  'grandparent',
  'mother',
  'father',
  'pet'
]);

function around(parts: readonly Part[]): Found[] {
  const found: Found[] = [];
  const add = (title: string, relation: RelationType | undefined, more: { name?: string; color?: string }) => {
    if (!relation) return;
    const same = found.find(
      one =>
        one.relation === relation && (ofOne.has(relation) ? one.title === title || !more.name : one.name === more.name)
    );
    if (!same) found.push({ title, relation, ...more });
    else if (more.name && !same.name) same.name = more.name;
    else if (more.color && !same.color) same.color = more.color;
  };
  let last: { title: string; relation: RelationType; part: number } | undefined;
  for (const [i, { text: said, asks }] of parts.entries()) {
    const text = says.test(said) ? said.replace(age, '') : said;
    const next = parts[i + 1]?.text ?? '';
    let match: RegExpExecArray | null;
    const pronoun = /^[她他](?=[自本这就最也特一还是只超喜爱偏])/.test(text);
    if (last && !asks && (pronoun || (last.part === i - 1 && /^最(?:喜欢|爱)/.test(text)))) {
      const words = likesColor.exec(text.slice(pronoun ? 1 : 0))?.[1];
      const color = words && shade(words, /^(?:mother|father)$/.test(last.relation));
      if (color) add(last.title, last.relation, { color });
      continue;
    }
    if (asks) continue;
    if ((match = petIs.exec(text))) {
      // “头像是我猫” tells what is on a picture.
      if (!/[这那它他她我你说谁啥什么最都也]|头像|照片|[图壁]|屏保|封面|桌面|背景|表情|视频/.test(match[1]!))
        add(`我${match[2]!}`, 'pet', { name: match[1]! });
      continue;
    }
    if ((match = personIs.exec(text))) {
      if (wholeName(match[1]!)) add(`我${match[3]!}`, relationOf(match[3]!), { name: match[1]! });
      continue;
    }
    if ((match = titled.exec(text))) {
      add('', /老师$/.test(match[1]!) ? 'teacher' : 'manager', { name: match[1]! });
      continue;
    }
    if ((match = isNamed.exec(text))) {
      const name = spelled(match[2]!, next) ?? (wholeName(match[2]!) ? match[2] : undefined);
      if (name) add(`我${match[1]!}`, relationOf(match[1]!), { name });
      continue;
    }
    const given = says.exec(text);
    if (given && (match = named.exec(text))) {
      const name = match[3]!;
      const relation = new RegExp(`^${pets}$`).test(match[2]!) ? 'pet' : relationOf(match[2]!);
      // Without 我 a child or a husband may be anybody's: “同事生了 孩子叫豆豆”.
      const mine = match[1] && !/^(?:[那这]个|.*新来)/.test(match[1]);
      const whose =
        !relation || !ofOne.has(relation)
          ? true
          : relation === 'child'
            ? mine || (!match[1] && !last && !parts.slice(0, i).some(part => someChild.test(part.text)))
            : match[1];
      if (whose && /叫|名/.test(given[0]) && afterCalled(name)) add(`我${match[2]!}`, relation, { name });
      continue;
    }
    if (familyName.test(text)) {
      const title = familyName.exec(text)![1]!;
      const name = /^叫(.{1,4})$/.exec(next)?.[1];
      if (name && afterCalled(name)) add(`我${title}`, relationOf(title), { name });
      continue;
    }
    if ((match = justRelation.exec(text))) {
      const title = match[2]!;
      const before = parts[i - 1]?.text ?? '';
      // “我老公 阿坤” and “小夏明天过来 我同事”.
      const known = spokenOf.exec(before)?.[1];
      // “跟你提过阿冬吗 我那个同学” asks, and still says who that is.
      const name = wholeName(next) ? next : known && wholeName(known) ? known : nameAt(before);
      if (name) add(`我${title}`, relationOf(title), { name });
      last = { title: `我${title}`, relation: relationOf(title)!, part: i };
      continue;
    }
    for (const { index, 0: whole, 1: own, 2: title } of text.matchAll(beside)) {
      const rest = text.slice(index + whole.length);
      const parent = new RegExp(`^(?:${parents})$`).test(title!);
      const relation = parent ? (/[爸父]/.test(title!) ? 'father' : 'mother') : relationOf(title!);
      if (!relation || (!own && young.test(title!) && !withThem.test(whole))) continue;
      const name = parent ? undefined : nameAt(rest);
      if (name) add(`我${title}`, relation, { name });
      if (own || parent) {
        last = { title: `我${title}`, relation, part: i };
        const words = own && likesColor.exec(rest.slice(name?.length ?? 0))?.[1];
        const color = words && shade(words, parent);
        if (color) add(`我${title}`, relation, { color });
      }
    }
  }
  return found;
}

export function peopleSaid(typed: string): PersonClaim[] {
  const own = ownWords(typed);
  if (
    !new RegExp(`${relationWords}|${parents}|${pets}|们.{1,4}[长理任管监师板]`).test(simplified(own)) ||
    !mayPropose(typed)
  )
    return [];
  const written = (text: string) => asWritten(own, text);
  return around(partsOf(own))
    .filter(({ name, color }) => name || color)
    .slice(0, 3)
    .map(({ title, relation, name, color }) => {
      const called = name && written(name);
      // “喜欢粉的” is “粉色” on the page.
      const shown = color && (color.length > 1 ? written(color) : `${written(color)}色`);
      const who = title && `我${written(title.slice(1))}`;
      const mention = ofOne.has(relation) || !called ? who : `${who.slice(1)}${called}`;
      // The statement as it was meant, with the subject people leave out. The validator reads this one.
      const evidence = ofOne.has(relation)
        ? `${who}${called ? `叫${called}` : ''}${shown ? `${called ? '，' : ''}喜欢${shown}` : ''}`
        : `我${mention}`;
      return {
        mention,
        name: called ?? null,
        relation,
        ...(shown && ofOne.has(relation) ? { favoriteColor: shown } : {}),
        polarity: 'affirm',
        speaker: 'self',
        evidence,
        confidence: 1
      };
    });
}

// ── A name put right ──────────────────────────────────────────────────────────────────────────────────────────
// “前天提到的同事名字写错了 是乔然”, “编辑不叫小陈 是小程”. Somebody who still waits to be confirmed is changed at once, and one
// who is saved is asked about (MOMO-US-119).
export type Waiting = { id: string; name: string; relation: RelationType };
const mistaken = /(?:打|写|说|记|拼|念|发|叫|搞|弄)错|不叫|名字(?:不对|改)/;
// “不是彬 是文武斌的斌”: the right character is explained, and the name it stands in is not said again.
const rightChar =
  /(?:^|[\s,，。.;；!！])(?:应该|其实|正确的|我说的)?是?([^\s,，。.;；!！?？不]{1,6})的(\p{Script=Han})(?=$|[\s,，。.;；!！啊呀哈哦])/u;
const wrongChar =
  /不是(?:[^\s,，。.;；!！?？]{1,6}的)?(\p{Script=Han})(?=$|[\s,，。.;；!！啊呀哈哦])|(?:^|[\s,，。.;；!！])(\p{Script=Han})字?(?:写|打)错了?(?=$|[\s,，。.;；!！])/u;
export function respeltChar(input: string, names: readonly string[]) {
  const text = simplified(input.normalize('NFKC'));
  const [, denied, mistyped] = wrongChar.exec(text) ?? [];
  const old = denied ?? mistyped;
  const now = rightChar.exec(old ? text.replace(wrongChar, ' ') : text)?.[2];
  if (!old || !now || old === now) return;
  const fits = names.filter(name => simplified(name).includes(old));
  const [name] = fits;
  if (!name || fits.length > 1) return;
  const at = simplified(name).indexOf(old);
  return { name, now: name.slice(0, at) + asWritten(input, now) + name.slice(at + 1) };
}
const last = (text: string) => [...text].at(-1);
export function respelled<T extends Waiting>(typed: string, waiting: readonly T[]): (T & { now: string }) | undefined {
  const text = simplified(typed.normalize('NFKC'));
  if (!waiting.length || !mayPropose(typed)) return;
  const shown = respeltChar(
    typed,
    waiting.map(({ name }) => name)
  );
  const whose = shown && waiting.find(({ name }) => name === shown.name);
  if (whose) return { ...whose, now: shown.now };
  if (!mistaken.test(text)) return;
  const parts = partsOf(ownWords(typed));
  const all = parts.map(part => part.text).join(' ');
  const known = waiting.map(one => ({ one, name: simplified(one.name) }));
  const names: string[] = [];
  for (const [i, { text, asks }] of parts.entries()) {
    if (asks) continue;
    const next = parts[i + 1]?.text ?? '';
    // “是小堂不是小唐”: the right one is the first.
    const denied = text.indexOf('不是', 1);
    const said = /[叫是]\s?([A-Z][a-z]{1,11}|\p{Script=Han}{2,12})$/u.exec(
      denied < 0 ? text : text.slice(0, denied).trimEnd()
    )?.[1];
    const name = said && (spelled(said, next) ?? (/^[A-Z]/.test(said) || said.length <= 3 ? said : undefined));
    if (name && !/^(?:不|的|我|他|她|个|这|那|什么)|的/.test(name)) names.push(name);
    // “是三个水的淼 小淼”.
    const char = /的(\p{Script=Han})$/u.exec(text)?.[1];
    if (char && next.includes(char) && wholeName(next)) names.push(next);
  }
  const old = known.filter(
    ({ name }) => all.includes(name) || (/[哥姐总工]$/.test(name) && /不是(.)(?:\s|$)/u.exec(all)?.[1] === name[0])
  );
  const meant = new Set([...all.matchAll(new RegExp(relationWords, 'gu'))].map(([found]) => relationOf(found)));
  for (const now of names) {
    const others = known.filter(({ name }) => name !== now);
    if (others.length !== known.length) continue;
    const near = (list: typeof known) =>
      list.length > 1
        ? list.filter(({ name }) => name.length === now.length && [...name].some(char => now.includes(char)))
        : list;
    const [target, second] = near(old.length ? old : others.filter(({ one }) => meant.has(one.relation)));
    if (target && !second && (target.name.length === now.length || last(target.name) === last(now)))
      return { ...target.one, now: asWritten(typed, now) };
  }
}
// Only the name from this message: what waits is not used in a conversation before it is confirmed.
export const respelledLine = (language: ReplyLanguage, name: string) =>
  language === 'en'
    ? `The user put right the name of somebody who still waits to be confirmed. It now reads “${name}” under “Memory & data”, and it is kept once the user confirms it there. You may say that the name is changed. Do not say that the person is saved.`
    : `用户更正了一个人的名字，这个人还在等用户确认。「记忆与数据」里已经改成「${name}」，用户在那里确认后才会记住。可以说名字改好了，不要说已经记住这个人。`;
