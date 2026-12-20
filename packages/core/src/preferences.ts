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
  ['dogs', '狗']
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
const englishColorStatement = new RegExp(
  `^(?:i\\s+(no longer like|no longer prefer|don['’]t like|do not like|dont like|don['’]t prefer|do not prefer|dont prefer|like|love|prefer)\\s+(?:the\\s+)?(?:colou?r\\s+)?(${englishColorAlternation})(?:\\s+any(?:\\s+)?more)?|my\\s+favou?rite\\s+colou?r\\s+is\\s+(${englishColorAlternation}))\\.?$`,
  'i'
);
const english = new Map([...hobbies, ...colors].map(([en, zh]) => [zh, en]));
english.set('看书', 'reading');
english.set('墨绿', 'dark green');
english.set('天蓝', 'sky blue');
export function englishPreference(value: string) {
  return english.get(value) ?? value;
}
const chineseHobby = '阅读|跑步|旅行|摄影|画画|游泳|爬山|喝茶|喝咖啡|看书|听音乐|猫|狗';
const englishHobby = [...hobbies.keys()].sort((a, b) => b.length - a.length).join('|');
const chineseList = new RegExp(`^(?:${chineseHobby})(?:(?:和|、|与|跟|还有|以及)(?:${chineseHobby}))*$`);
const englishList = new RegExp(
  `^(?:${englishHobby})(?:(?:,\\s*|\\s+)(?:and\\s+|as well as\\s+)?(?:${englishHobby}))*$`,
  'i'
);
// Each allow-listed hobby is a separate current value with its own source and withdrawal.
function hobbyList(list: string, english: boolean) {
  const items = english
    ? (list.toLowerCase().match(new RegExp(englishHobby, 'g')) ?? []).map(item => hobbies.get(item)!)
    : (list.match(new RegExp(chineseHobby, 'g')) ?? []);
  return [...new Set(items)];
}
export function hobbyStatements(text: string): string[] {
  const chinese = text.match(/^我(?:一直|平时|也|还)?(?:很|特别|比较)?喜欢(.+)$/)?.[1];
  if (chinese && chineseList.test(chinese)) return hobbyList(chinese, false);
  const english = text.match(
    /^(?:i (?:also |really |now |still )?(?:like|love|enjoy)|my (?:favou?rite )?(?:hobby is|hobbies are)) (.+?)\.?$/i
  )?.[1];
  if (english && englishList.test(english.trim())) return hobbyList(english, true);
  return [];
}
export function hobbyStatement(text: string) {
  return hobbyStatements(text)[0];
}
// A bare list right after a hobby clause, e.g. the “running and reading” of “I enjoy photography, running and reading”.
export function hobbyContinuation(text: string): string[] {
  const list = text
    .replace(/^(?:还有|以及|也有|and\s+|as well as\s+)/i, '')
    .replace(/\.$/, '')
    .trim();
  if (chineseList.test(list)) return hobbyList(list, false);
  if (englishList.test(list)) return hobbyList(list, true);
  return [];
}
export function hobbyWithdrawal(text: string): string[] {
  const chinese = text.match(/^我(?:现在|已经|其实)?(?:不再|不|没那么)喜欢(.+?)了?$/)?.[1];
  if (chinese && chineseList.test(chinese)) return hobbyList(chinese, false);
  const english = text.match(
    /^i (?:no longer|don['’]t|do not|dont) (?:like|enjoy|love) (.+?)(?:\s+any\s?more)?\.?$/i
  )?.[1];
  if (english && englishList.test(english.trim())) return hobbyList(english, true);
  return [];
}

// Require a whole color name. Neither “喜欢蓝色的衣服” nor “喜欢看夜色”
// declares a general preference, and a bare “咖啡” may mean the drink.
const palette =
  /^(?:[深浅淡亮暗暖冷]?[红橙黄绿青蓝紫粉黑白灰棕褐金银米]|粉红|橘|橘黄|橘红|玫红|酒红|大红|天蓝|天空蓝|海蓝|湖蓝|藏蓝|宝蓝|湛蓝|靛蓝|蓝绿|青绿|墨绿|草绿|薄荷绿|翠绿|橄榄绿|牛油绿|森林绿|薰衣草紫|香芋紫|紫罗兰|樱花粉|奶白|米白|卡其|咖啡|驼|鹅黄|柠檬黄|珊瑚粉|奶油黄)色$/;
const declaration =
  /^(?:(?:请|帮我)?记住\s*:?\s*)?(?:现在)?我(?:现在|目前|一直|平时|最近)?(?:最|更|很|特别|比较|非常|也|改为|改成)?(?:喜欢|偏爱|爱)(?:的颜色是)?\s*:?\s*(.+?)了?$/;
const withdrawal = /^我(?:现在|已经)?不(?:再)?喜欢(.+?)了?$/;

export function companionFavoriteColorQuestion(text: string) {
  const value = text
    .trim()
    .replace(/[。！？!?]+$/u, '')
    .replace(/[啊呀呢嘛]+$/u, '')
    .trim();
  return (
    /^(?:你|您|momo|助手|ai).*?(?:(?:最)?喜欢的颜色(?:是)?(?:什么|哪种|哪个)(?:颜色)?|(?:最)?喜欢(?:什么|哪种|哪个)颜色)$/iu.test(
      value
    ) || /^(?:what(?:'s| is)\s+your|what\s+(?:colour|color)\s+do\s+you\s+like)\b.*$/iu.test(value)
  );
}

/** Whether the current question can be answered using the companion's own color. */
export function companionColorIsRelevant(text: string) {
  const value = text
    .trim()
    .replace(/[。！？!?]+$/u, '')
    .replace(/[啊呀呢嘛]+$/u, '')
    .trim();
  return (
    companionFavoriteColorQuestion(value) ||
    /^(?:我们|咱们)(?:俩|两个)?(?:最)?喜欢的颜色(?:是)?(?:一样|相同)(?:吗|不)?$/u.test(value) ||
    /^(?:do we like the same color|are our favorite colors the same|is your favorite color the same as mine)[?]?$/iu.test(
      value
    )
  );
}

/** Return one explicit palette color from an answer to the companion-color question. */
export function companionFavoriteColorAnswer(question: string, answer: string) {
  if (!companionFavoriteColorQuestion(question)) return;
  const text = answer.trim();
  const found = new Set<string>();
  for (const [name, color] of englishColors) {
    if (new RegExp(`\\b${escapeRegExp(name)}\\b`, 'iu').test(text)) found.add(color);
  }
  for (const match of text.match(
    /[深浅淡亮暗暖冷]?(?:红|橙|黄|绿|青|蓝|紫|粉|黑|白|灰|棕|褐|金|银|米)(?:色)?|粉红色?|橘色?|橘黄色?|天蓝色?|藏蓝色?|墨绿色?|薄荷绿色?|森林绿色?|橄榄绿色?|薰衣草紫色?|卡其色?|珊瑚粉色?/gu
  ) ?? []) {
    const value = match.endsWith('色') ? match : `${match}色`;
    if (palette.test(value)) found.add(value);
  }
  return found.size === 1 ? [...found][0] : undefined;
}

export function colorStatement(text: string) {
  const en = text.match(englishColorStatement);
  if (en) {
    const value = (en[2] ?? en[3])!.toLowerCase().replace(/^grey$/, 'gray');
    const color = colors.get(value);
    if (color) return { color, negative: /^(?:no longer|don['’]t|do not|dont)/i.test(en[1] ?? '') };
    return;
  }
  const change = chineseColorStatement(text);
  if (change) return { color: change.color, negative: change.negative };
}

// Person profiles keep the literal spelling as evidence, even when the user's own fact would add 色.
export function chineseColorStatement(text: string) {
  const negative = text.match(withdrawal);
  const value =
    (negative ?? text.match(declaration))?.[1] ?? text.match(/^我的?(?:最喜欢|最爱|偏好)的?颜色是(.+)$/)?.[1];
  if (!value) return;
  const color = value.endsWith('色') ? value : `${value}色`;
  if (!palette.test(color) || (value !== color && !text.includes('颜色') && (value.length < 2 || value === '咖啡')))
    return;
  return { color, literal: value, negative: !!negative };
}

const colorCue = /颜色|配色|色系|什么色|啥色|哪(?:一)?(?:种|个)?色|\bcolou?rs?\b/i;
const withParent = /我[和跟与](?:我的?)?(?:爸爸?|妈妈?|老爸|老妈|父亲|母亲)(?:最)?(?:喜欢|爱|偏爱)/;
const owner =
  /我(?:的)?(?:现在|目前|以前|之前|原来|过去|曾经)?(?:的)?(?:最|更)?(?:喜欢|爱|偏爱|偏好|颜色|配色|色系)|\b(?:my (?:favou?rite )?colou?r|colou?r (?:do|did) i (?:like|prefer))\b/i;
// Only a broad preference question can also bring in a favorite color. A request for
// interests (including a personalized recommendation) is specific to hobbies.
const generalPreference =
  /我(?:现在|目前|以前|之前|最)?喜欢(?:什么|啥)|我的?(?:现在的|以前的|之前的)?偏好|\bwhat (?:do i (?:like|enjoy)|did i (?:use to )?(?:like|enjoy))\b/i;

// Resolve the topic per clause so “喜欢什么颜色” never retrieves an unrelated hobby.
export function preferenceQuestions(input: string) {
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
    broad,
    taste,
    preference:
      other.find(
        q =>
          /喜欢|偏好|爱好|我的?(?:现在的|以前的|之前的)?兴趣|兴趣.*推荐|\bmy (?:favou?rite |previous )?(?:hobby|hobbies|interests)\b/i.test(
            q
          ) || hobbyStatement(q)
      ) ??
      broad ??
      activity ??
      (personalized ? input : undefined),
    color: clauses.find(
      q =>
        colorCue.test(q) &&
        (owner.test(q) || withParent.test(q) || /^(?:which|what) colou?r is my favou?rite[?？.!]*$/i.test(q.trim()))
    )
  };
}
