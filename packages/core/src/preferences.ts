import { simplified, withoutEnd } from './language.js';

// Use the existing stored values in both directions. A translation is only a
// rendering of a fact, never a second source, version or deletion target.
const hobbies = new Map([
  ['photography', '摄影'],
  ['drawing', '画画'],
  ['running', '跑步'],
  ['reading', '阅读'],
  ['traveling', '旅行'],
  ['swimming', '游泳'],
  ['hiking', '爬山'],
  ['drinking tea', '喝茶'],
  ['drinking coffee', '喝咖啡'],
  ['listening to music', '听音乐'],
  ['cats', '猫'],
  ['dogs', '狗'],
  ['cooking', '做饭'],
  ['baking', '烘焙'],
  ['working out', '健身'],
  ['yoga', '瑜伽'],
  ['cycling', '骑行'],
  ['walking', '散步'],
  ['camping', '露营'],
  ['skiing', '滑雪'],
  ['fishing', '钓鱼'],
  ['basketball', '篮球'],
  ['soccer', '足球'],
  ['badminton', '羽毛球'],
  ['table tennis', '乒乓球'],
  ['tennis', '网球'],
  ['dancing', '跳舞'],
  ['singing', '唱歌'],
  ['playing guitar', '弹吉他'],
  ['playing piano', '弹钢琴'],
  ['watching movies', '看电影'],
  ['watching TV shows', '追剧'],
  ['watching anime', '看动漫'],
  ['playing video games', '打游戏'],
  ['board games', '桌游'],
  ['writing', '写作'],
  ['calligraphy', '书法'],
  ['crafts', '手工'],
  ['gardening', '养花']
]);
// Other ways to say a listed hobby. They store the value above, so a later withdrawal in other words still matches.
const chineseAliases = new Map([
  ['拍照', '摄影'],
  ['绘画', '画画'],
  ['慢跑', '跑步'],
  ['夜跑', '跑步'],
  ['旅游', '旅行'],
  ['登山', '爬山'],
  ['听歌', '听音乐'],
  ['猫咪', '猫'],
  ['狗狗', '狗'],
  ['烹饪', '做饭'],
  ['下厨', '做饭'],
  ['做瑜伽', '瑜伽'],
  ['练瑜伽', '瑜伽'],
  ['骑车', '骑行'],
  ['骑自行车', '骑行'],
  ['打篮球', '篮球'],
  ['踢足球', '足球'],
  ['打羽毛球', '羽毛球'],
  ['打乒乓球', '乒乓球'],
  ['打网球', '网球'],
  ['吉他', '弹吉他'],
  ['钢琴', '弹钢琴'],
  ['电影', '看电影'],
  ['看剧', '追剧'],
  ['看电视剧', '追剧'],
  ['动漫', '看动漫'],
  ['玩游戏', '打游戏'],
  ['玩桌游', '桌游'],
  ['练书法', '书法'],
  ['做手工', '手工'],
  ['种花', '养花'],
  ['园艺', '养花']
]);
const englishAliases = new Map([
  ['going to the gym', '健身'],
  ['playing basketball', '篮球'],
  ['playing soccer', '足球'],
  ['playing badminton', '羽毛球'],
  ['playing table tennis', '乒乓球'],
  ['playing tennis', '网球'],
  ['playing the guitar', '弹吉他'],
  ['playing the piano', '弹钢琴'],
  ['movies', '看电影'],
  ['anime', '看动漫'],
  ['video games', '打游戏'],
  ['playing board games', '桌游']
]);
const colors = new Map([
  ['blue', '蓝色'],
  ['green', '绿色'],
  ['purple', '紫色'],
  ['red', '红色'],
  ['orange', '橙色'],
  ['yellow', '黄色'],
  ['pink', '粉色'],
  ['black', '黑色'],
  ['white', '白色'],
  ['gray', '灰色'],
  ['brown', '棕色'],
  // No gold and silver: “I like silver” is about jewelry as often.
  ['beige', '米色'],
  ['teal', '蓝绿色'],
  ['dark green', '墨绿色'],
  ['light blue', '浅蓝色'],
  ['sky blue', '天蓝色'],
  ['navy blue', '藏蓝色'],
  ['mint green', '薄荷绿色'],
  ['forest green', '森林绿色'],
  ['olive green', '橄榄绿色'],
  ['lavender', '薰衣草紫色'],
  ['khaki', '卡其色'],
  ['off-white', '米白色'],
  ['coral pink', '珊瑚粉色']
]);
const englishColors = new Map([...colors, ['grey', '灰色']]);
const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const englishColorAlternation = [...englishColors.keys()]
  .sort((a, b) => b.length - a.length)
  .map(escapeRegExp)
  .join('|');
// “My favorite color is actually blue now”, “change my favorite color to blue, please” and “blue is my favorite color”.
const myColor =
  '(?:my\\s+fav(?:ou?rite)?\\s+colou?r|the\\s+colou?r\\s+i\\s+(?:like|love|prefer)\\s+(?:the\\s+)?(?:best|most))';
const englishColorStatement = new RegExp(
  `^(?:(?:actually|sorry|no|well|oh)\\s+)?(?:i\\s+(no longer like|no longer prefer|don['’]t like|do not like|dont like|don['’]t prefer|do not prefer|dont prefer|like|love|prefer)\\s+(?:the\\s+)?(?:colou?r\\s+)?(${englishColorAlternation})(?:\\s+any(?:\\s+)?more)?|` +
    `${myColor}\\s+(?:now\\s+)?(?:is|should\\s+be|(?:has\\s+)?changed\\s+to)\\s+(?:(?:actually|really|now)\\s+)?(${englishColorAlternation})(?:\\s+(?:now|actually|instead|these\\s+days))?|` +
    `(?:(?:please|can|could|you|u)\\s+){0,3}(?:change|switch|set)\\s+${myColor}\\s+to\\s+(${englishColorAlternation})(?:\\s+(?:please|pls|now|instead))?|` +
    `(${englishColorAlternation})\\s+is\\s+(?:(?:actually|really|now)\\s+)?${myColor}(?:\\s+(?:now|actually|these\\s+days))?)\\.?$`,
  'i'
);
const english = new Map([...hobbies, ...colors].map(([en, zh]) => [zh, en]));
english.set('看书', 'reading');
english.set('墨绿', 'dark green');
english.set('天蓝', 'sky blue');
export function englishPreference(value: string) {
  return english.get(value) ?? value;
}
// Every value stays on an allow-list: an open “我喜欢…” would also store who someone likes.
const longestFirst = (words: Iterable<string>) => [...words].sort((a, b) => b.length - a.length).join('|');
const chineseHobbies = new Map([
  ...[...hobbies.values(), '看书'].map(value => [value, value] as const),
  ...chineseAliases
]);
const englishHobbies = new Map([...hobbies, ...englishAliases].map(([en, zh]) => [en.toLowerCase(), zh]));
const englishHobby = longestFirst(englishHobbies.keys());
const chineseSeparator = /和|、|与|跟|还有|以及/;
// An unlisted item is dropped without losing its listed neighbours, as long as it reads as one more plain item.
const plainItem = /^(?!.*[你您他她它我谁的])[\p{Script=Han}]{2,5}$/u;
const englishList = new RegExp(
  `^(?:${englishHobby})(?:(?:,\\s*|\\s+)(?:and\\s+|as well as\\s+)?(?:${englishHobby}))*$`,
  'i'
);
// Each allow-listed hobby is a separate current value with its own source and withdrawal.
function chineseHobbyList(list: string): string[] {
  const items = list.split(chineseSeparator);
  const known = items.flatMap(item => chineseHobbies.get(item) ?? []);
  // “猫和老鼠” is a title. A bare animal only counts when every item is a hobby.
  if (known.length < items.length)
    return items.every(item => chineseHobbies.has(item) || plainItem.test(item))
      ? [...new Set(known.filter(value => value.length > 1))]
      : [];
  return [...new Set(known)];
}
function englishHobbyList(list: string): string[] {
  if (!englishList.test(list)) return [];
  const items = list.toLowerCase().match(new RegExp(englishHobby, 'g')) ?? [];
  return [...new Set(items.map(item => englishHobbies.get(item)!))];
}
export function hobbyStatements(typed: string): string[] {
  const text = simplified(typed);
  const chinese =
    text.match(
      /^我(?:一直|平时|平常|最近|现在|其实|也|还)*(?:最|很|特别|比较|非常|超|超级|挺)?(?:喜欢|喜爱|热爱|爱)(.+)$/
    )?.[1] ?? text.match(/^我的?(?:兴趣爱好|爱好|兴趣)(?:现在|其实|应该)?(?:是|有|包括|改成了?|换成了?)(.+)$/)?.[1];
  if (chinese) return chineseHobbyList(withoutEnd(chinese, /[了啦]/));
  const english = text.match(
    /^(?:i (?:also |really |now |still )?(?:like|love|enjoy)|my (?:favou?rite )?(?:hobby is|hobbies are)(?: actually| really| now)?) (.+?)\.?$/i
  )?.[1];
  return english ? englishHobbyList(english.trim()) : [];
}
export function hobbyStatement(text: string) {
  return hobbyStatements(text)[0];
}
// A bare list right after a hobby clause, e.g. the “running and reading” of “I enjoy photography, running and reading”.
export function hobbyContinuation(text: string): string[] {
  const list = simplified(text)
    .replace(/^(?:还有|以及|也有|and\s+|as well as\s+)/i, '')
    .replace(/\.$/, '')
    .trim();
  // Without its own verb the clause may be anything, so every item must be a listed hobby.
  if (list.split(chineseSeparator).every(item => chineseHobbies.has(item))) return chineseHobbyList(list);
  return englishHobbyList(list);
}
export function hobbyWithdrawal(typed: string): string[] {
  const text = simplified(typed);
  const chinese = text.match(/^我(?:现在|已经|其实)?(?:不再|不|没那么)(?:喜欢|爱)(.+?)了?$/)?.[1];
  if (chinese) return chineseHobbyList(chinese);
  // One space is enough here, because the rest of them is trimmed off.
  const english = text.match(
    /^i (?:no longer|don['’]t|do not|dont) (?:like|enjoy|love) (.+?)(?:\sany\s?more)?\.?$/i
  )?.[1];
  return english ? englishHobbyList(english.trim()) : [];
}

// Require a whole color name. Neither “喜欢蓝色的衣服” nor “喜欢看夜色”
// declares a general preference, and a bare “咖啡” may mean the drink.
const colorName =
  /(?:[深浅淡亮暗暖冷]?[红橙黄绿青蓝紫粉黑白灰棕褐金银米]|粉红|橘|橘黄|橘红|玫红|酒红|大红|枣红|天蓝|天空蓝|海蓝|湖蓝|藏蓝|藏青|宝蓝|湛蓝|靛蓝|蓝绿|青绿|墨绿|草绿|薄荷绿|翠绿|橄榄绿|牛油绿|森林绿|薰衣草紫|香芋紫|紫罗兰|樱花粉|奶白|米白|卡其|咖啡|驼|鹅黄|柠檬黄|珊瑚粉|奶油黄)/;
const palette = new RegExp(`^${colorName.source}色$`);
// A shade that is on no list, “湖水蓝” or “奶茶色”. Only for what waits to be confirmed: “口红” and “米粉” end like a color too,
// so without 色 only the endings count that hardly any other word has.
export function likelyColor(typed: string) {
  const value = withoutEnd(simplified(typed), /的/);
  const known = canonicalColor(value);
  if (known) return value === '咖啡' ? undefined : known;
  if (!/^\p{Script=Han}{2,5}$/u.test(value) || !/(?:[蓝绿紫灰棕]|色)$/.test(value)) return;
  if (/[我你他她的了是成为用换买选穿涂种个这那什么]|[本角特景脸颜气夜货各彩同声起神润好女黄哪]色/.test(value)) return;
  return value.endsWith('色') ? value : `${value}色`;
}
// A color has no space in it, so the value starts at the first other character and the spaces before it have one reading.
const declaration =
  /^(?:(?:请|帮我)?记住\s*(?::\s*)?)?(?:现在)?我(?:现在|目前|其实|一直|平时|最近)?(?:最|更|很|特别|比较|非常|也|改为|改成)?(?:喜欢|偏爱|爱)(?:的颜色是)?\s*(?::\s*)?(\S.*?)了?$/;
const withdrawal =
  /^我(?:现在|已经)?(?:不(?:再|咋个?|怎么|太|大|那么)?喜欢|看腻了?)(.+?)了?$|^我(?:现在|已经)?一?看到?(.+?)[都就](?:反胃|想吐|恶心|烦)了?$/;
// “我最喜欢的颜色其实是蓝色”, “把我喜欢的颜色从紫色改成蓝色”: what stands between the topic and its value may say how sure or how
// new it is. “我最喜欢的是蓝色” is no general preference: it may be one of three scarves.
const named = new RegExp(
  '^(?:(?:请|麻烦|帮我){0,2}把(?:我|本人)?|(?:现在)?(?:我|本人))(?:现在|目前|其实|一直|平时|最近)?的?' +
    '(?:(?:最|更)?(?:喜欢|偏爱|爱)|偏好)的?颜色(?:从.{1,8}?)?' +
    '(?:现在|目前|其实|应该|应当|一直|已经|早就|都|就|还|也)*(?:是|为|(改成|改为|换成|换为|变成))了?\\s*(?::\\s*)?(\\S.*)$'
);
const lead = /^(?:(?:那个|其实|不过|但是?|对了|嗯|哦|啊)[\s.]*){1,3}(?=\S)/;
// “蓝色才是我最喜欢的颜色”.
const namedLast = /^(\S{1,6}?)(?:才|就|其实)?是我(?:现在|目前)?的?(?:最喜欢|最爱)的?颜色$/;

function colorQuestionText(text: string) {
  return withoutEnd(withoutEnd(simplified(text.trim()), /[。！？!?.]/), /[啊呀呢嘛]/).trim();
}

export function companionFavoriteColorQuestion(text: string, previous?: string) {
  const value = colorQuestionText(text);
  // Only the preceding, authorized topic can disambiguate a bare “你呢”.
  if (/^(?:[你您]呢|(?:what|how) about you|and you)[。！？!?.]*$/iu.test(text.trim()))
    return (
      !!previous && (preferenceQuestions(previous).direct || !!colorStatement(withoutEnd(previous.trim(), /[。.!！]/)))
    );
  return (
    /^(?:请问[，, ]*)?(?:(?:momo|助手|ai)[，, ]*)?(?:你|您|momo|助手|ai)(?:(?:自己|本人)(?:的)?)?(?:最|更)?(?:喜欢|偏爱|爱|钟意)(?:的颜色(?:是)?(?:什么|啥|哪(?:一)?(?:种|个)?)(?:颜色)?|(?:的是)?(?:什么|啥|哪(?:一)?(?:种|个)?)颜色)$/iu.test(
      value
    ) ||
    /^(?:what(?:['’]s| is) your favou?rite colou?r|(?:what|which) colou?r do you (?:like|prefer)(?: (?:best|most|the most))?|which colou?r is your favou?rite)$/iu.test(
      value
    )
  );
}

export function companionColorComparison(text: string) {
  const value = colorQuestionText(text);
  return (
    /^(?:我们|咱们)(?:俩|两个)?(?:最)?喜欢的颜色(?:是)?(?:一样|相同)(?:吗|不)?$/u.test(value) ||
    /^(?:do we like the same colou?r|are our favou?rite colou?rs the same|is your favou?rite colou?r the same as mine)$/iu.test(
      value
    )
  );
}

/** Whether the current question can be answered using the companion's own color. */
export function companionColorIsRelevant(text: string, previous?: string) {
  return companionFavoriteColorQuestion(text, previous) || companionColorComparison(text);
}

// Match longer shades before their base colors, e.g. “sky blue” is one color.
// A bare Chinese color can also be an alternative (“也喜欢红。”). Require a boundary so
// words like 白天 or 银杏 don't count as extra colors in an explanation.
export const colorMention = new RegExp(
  `\\b(?:${englishColorAlternation})\\b|${colorName.source}(?:色|(?=$|[\\s\\p{P}]|也|都|和|或|还是|还有|更|挺|不错))`,
  'giu'
);
const uncertainColor =
  /不(?:太|是很|敢|能|大|怎么)?(?:确定|肯定)|说不准|不一定|没想好|也许|可能是|大概是|好像是|猜的|随口说|开玩笑|\b(?:not (?:really |quite )?(?:sure|certain)|unsure|undecided|maybe|perhaps|probably|i guess|just kidding)\b/iu;

/** Return one explicit palette color from the companion's own answer, never a guess or quotation. */
export function companionFavoriteColorAnswer(question: string, answer: string, previous?: string) {
  if (!companionFavoriteColorQuestion(question, previous)) return;
  return statedCompanionColor(answer);
}

export function statedCompanionColor(answer: string) {
  const text = simplified(answer.trim());
  // A later, independent question (e.g. 'Blue. And you?') does not invalidate a clear choice.
  if (/^[^，,。！!.；;—\n]*[?？]/u.test(text) || uncertainColor.test(text)) return;
  const lead = text.split(/[，,。！？!?.；;—\n]/u, 1)[0]!.trim();
  const value = lead
    .replace(
      /^(?:(?:我最喜欢的是|我(?:自己)?(?:最|更|很|比较)?(?:喜欢|偏爱|爱)(?:的颜色是)?|我的最爱是|我会选|我的首选是)\s*|(?:my favou?rite colou?r is|i (?:like|love|prefer)|i['’]d (?:choose|pick))\s+)/iu,
      ''
    )
    .replace(/(?:[呀啊]|(?<!\s)\s+(?:best|most|the most))$/iu, '');
  const color = canonicalColor(value);
  if (!color) return;
  const mentioned = text.match(colorMention) ?? [];
  if (mentioned.every(name => canonicalColor(name) === color)) return color;
}

export function canonicalColor(typed: string) {
  const value = simplified(typed);
  const color = englishColors.get(value.toLowerCase()) ?? (value.endsWith('色') ? value : `${value}色`);
  return palette.test(color) ? color : undefined;
}

export function colorStatement(text: string) {
  const en = text.match(englishColorStatement);
  if (en) {
    const value = (en[2] ?? en[3] ?? en[4] ?? en[5])!.toLowerCase().replace(/^grey$/, 'gray');
    const color = colors.get(value);
    if (color) return { color, negative: /^(?:no longer|don['’]t|do not|dont)/i.test(en[1] ?? '') };
    return;
  }
  const change = chineseColorStatement(text);
  if (change) return { color: change.color, negative: change.negative };
}

// Person profiles keep the literal spelling as evidence, even when the user's own fact would add 色.
export function chineseColorStatement(input: string) {
  // One character stays one character, so the value stands at the same place in the words as they were typed.
  const all = withoutEnd(simplified(input), /[了啦喽呀啊哦喔噢哟嘛呢哈~\s]/);
  const text = all.replace(lead, '');
  const negative = text.match(withdrawal);
  const [, order, told] = (!negative && text.match(named)) || [];
  const found = negative?.[1] ?? negative?.[2] ?? told ?? (text.match(namedLast) ?? text.match(declaration))?.[1];
  if (!found) return;
  // “是蓝色吧” is a guess, and “改成蓝色吧” is an order.
  const value = (order ? withoutEnd(found, /[了吧]/) : found).replace(/才对$/, '');
  const color = value.endsWith('色') ? value : `${value}色`;
  if (!palette.test(color) || (value !== color && !text.includes('颜色') && (value.length < 2 || value === '咖啡')))
    return;
  const at = all.lastIndexOf(value);
  return { color, literal: input.slice(at, at + value.length), negative: !!negative };
}

const colorCue = /颜色|配色|色系|什么色|啥色|哪(?:一)?(?:种|个)?色|\bcolou?rs?\b/i;
const withParent = /我[和跟与](?:我的?)?(?:爸爸?|妈妈?|老爸|老妈|父亲|母亲)(?:最)?(?:喜欢|爱|偏爱)/;
const owner =
  /我(?:的)?(?:现在|目前|以前|之前|原来|过去|曾经)?(?:的)?(?:最|更)?(?:喜欢|爱|偏爱|偏好|颜色|配色|色系)|\b(?:my (?:favou?rite )?colou?r|colou?r (?:do|did) i (?:like|prefer))\b/i;
// Only a broad preference question can also bring in a favorite color. A request for
// interests (including a personalized recommendation) is specific to hobbies.
const generalPreference =
  /我(?:现在|目前|以前|之前|最)?喜欢(?:什么|啥)|我的?(?:现在的|以前的|之前的)?偏好|我[^，。]{0,8}爱(?:干|做|玩)(?:点|些)?(?:什么|啥|嘛)|\bwhat (?:do i (?:like|enjoy)|did i (?:use to )?(?:like|enjoy))\b|\b(?:remember|know|recall|remind me|tell me) what i (?:like|love|enjoy)\b/i;

// Resolve the topic per clause so “喜欢什么颜色” never retrieves an unrelated hobby.
// “按我的兴趣给我推荐”. Looked for once, and not again from every 兴趣 in a long row.
const suggestsByInterest = (clause: string) =>
  clause.split(/[\r\u2028\u2029]/).some(line => {
    const at = line.indexOf('兴趣');
    return at >= 0 && line.includes('推荐', at + 2);
  });
// What it finds is for the rules that read on, in simplified characters, and not to be shown.
export function preferenceQuestions(typed: string) {
  const input = simplified(typed);
  const comparison = companionColorComparison(input);
  const clauses = input
    .normalize('NFKC')
    .split(/[，,。！？!?.；;\n]/)
    .map(s => s.trim());
  const other = clauses.filter(q => !colorCue.test(q) && !colorStatement(q));
  const broad = other.find(q => generalPreference.test(q));
  // “口味” can mean food. Use a hobby only for a personalized activity request.
  const taste = other.find(q => /(?:按照?|照|根据)我的?口味/.test(q));
  const activity = /(?:安排|推荐|选|挑).{0,8}(?:活动|件事|点事|去处|玩法)|(?:做点|玩)什么/.test(input)
    ? taste
    : undefined;
  const personalized =
    /\b(?:based on (?:my (?:interests|hobbies|preferences)|what i (?:like|enjoy))|(?:suits?|fits?) my (?:interests|hobbies|taste))\b/i.test(
      input
    ) &&
    /\b(?:activity|activities|something to do|what (?:should|can|could) i do)\b/i.test(input) &&
    !/\b(?:food|eat|recipe|meal|dinner|cook|dish)\b/i.test(input);
  const question = input.replace(/[\s，,。！？!?]/g, '').replace(/^(?:请问|请告诉我)?(?:你(?:还)?(?:记得|知道))?/, '');
  const direct =
    /^(?:(?:what(?:['’]s| is| was)|do you remember) my favou?rite colou?r|what colou?r (?:do|did) i (?:like|prefer)(?: (?:best|most))?|which colou?r is my favou?rite)[?？.!]*$/i.test(
      input.trim()
    ) ||
    /^我的?(?:现在|目前|以前|之前|原来|过去|曾经)?(?:最|更)?(?:喜欢|爱|偏爱|偏好)(?:的?颜色(?:是(?:什么|啥|哪(?:一)?种)(?:颜?色)?)?|(?:什么|啥|哪(?:一)?(?:种|个)?)颜?色)(?:吗|呢|来着)?$/.test(
      question
    );
  return {
    direct,
    comparison,
    broad,
    taste,
    preference:
      other.find(
        q =>
          /喜欢|偏好|爱好|我的?(?:现在的|以前的|之前的)?兴趣|\bmy (?:favou?rite |previous )?(?:hobby|hobbies|interests)\b/i.test(
            q
          ) ||
          suggestsByInterest(q) ||
          hobbyStatement(q)
      ) ??
      broad ??
      activity ??
      (personalized ? input : undefined),
    color: comparison
      ? input
      : clauses.find(
          q =>
            colorCue.test(q) &&
            (owner.test(q) || withParent.test(q) || /^(?:which|what) colou?r is my favou?rite[?？.!]*$/i.test(q.trim()))
        )
  };
}
