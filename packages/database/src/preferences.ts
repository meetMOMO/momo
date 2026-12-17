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
  ['brown', '棕色']
]);
const english = new Map([...hobbies, ...colors].map(([en, zh]) => [zh, en]));
english.set('看书', 'reading');
export function englishPreference(value: string) {
  return english.get(value) ?? value;
}
export function hobbyStatement(text: string) {
  const pref = text.match(
    /^我(?:一直|平时|也)?喜欢(阅读|跑步|旅行|摄影|画画|游泳|爬山|喝茶|喝咖啡|看书|听音乐|猫|狗)$/
  );
  if (pref) return pref[1];
  const value = text.match(
    /^(?:i (?:also |really |now )?(?:like|love|enjoy)|my (?:favou?rite )?hobby is) ([a-z ]+)\.?$/i
  )?.[1];
  return value && hobbies.get(value.toLowerCase());
}

// Require a whole color name. Neither “喜欢蓝色的衣服” nor “喜欢看夜色”
// declares a general preference, and a bare “咖啡” may mean the drink.
const palette =
  /^(?:[深浅淡亮暗暖冷]?[红橙黄绿青蓝紫粉黑白灰棕褐金银米]|粉红|橘|橘黄|橘红|玫红|酒红|大红|天蓝|天空蓝|海蓝|湖蓝|藏蓝|宝蓝|湛蓝|靛蓝|蓝绿|青绿|墨绿|草绿|薄荷绿|翠绿|橄榄绿|牛油绿|森林绿|薰衣草紫|香芋紫|紫罗兰|樱花粉|奶白|米白|卡其|咖啡|驼|鹅黄|柠檬黄|珊瑚粉|奶油黄)色$/;
const declaration =
  /^(?:(?:请|帮我)?记住\s*:?\s*)?(?:现在)?我(?:现在|目前|一直|平时|最近)?(?:最|更|很|特别|比较|非常|也|改为|改成)?(?:喜欢|偏爱|爱)(?:的颜色是)?\s*:?\s*(.+?)了?$/;
const withdrawal = /^我(?:现在|已经)?不(?:再)?喜欢(.+?)了?$/;

export function colorStatement(text: string) {
  const en = text.match(
    /^(i (?:no longer like|don['’]t like|do not like|like|love)|my favou?rite colou?r is) ([a-z]+)\.?$/i
  );
  if (en) {
    const color = colors.get(en[2]!.toLowerCase().replace(/^grey$/, 'gray'));
    if (color) return { color, negative: /no longer|don['’]t|do not/i.test(en[1]!) };
    return;
  }
  const negative = text.match(withdrawal);
  const value =
    (negative ?? text.match(declaration))?.[1] ?? text.match(/^我的?(?:最喜欢|最爱|偏好)的?颜色是(.+)$/)?.[1];
  if (!value) return;
  const color = value.endsWith('色') ? value : `${value}色`;
  if (!palette.test(color) || (value !== color && !text.includes('颜色') && (value.length < 2 || value === '咖啡')))
    return;
  return { color, negative: !!negative };
}

const colorCue = /颜色|配色|色系|什么色|啥色|哪(?:一)?(?:种|个)?色|\bcolou?rs?\b/i;
const owner =
  /我(?:的)?(?:现在|目前|以前|之前|原来|过去|曾经)?(?:的)?(?:最|更)?(?:喜欢|爱|偏爱|偏好|颜色|配色|色系)|\b(?:my (?:favou?rite )?colou?r|colou?r (?:do|did) i (?:like|prefer))\b/i;
const generalPreference =
  /我(?:现在|目前|以前|之前|最)?喜欢(?:什么|啥)|我的?(?:现在的|以前的|之前的)?偏好|\bwhat (?:do i (?:like|enjoy)|did i (?:use to )?like)$/i;

// Resolve the topic per clause so “喜欢什么颜色” never retrieves an unrelated hobby.
export function preferenceQuestions(input: string) {
  const clauses = input
    .normalize('NFKC')
    .split(/[，,。！？!?.；;\n]/)
    .map(s => s.trim());
  const other = clauses.filter(q => !colorCue.test(q) && !colorStatement(q));
  const broad = other.find(q => generalPreference.test(q));
  // “口味” can mean food. Use a hobby only for a personalized activity request.
  const activity = other.find(
    q =>
      /(?:按照?|照|根据)我的?口味/.test(q) &&
      /(?:安排|推荐|选|挑).{0,8}(?:活动|件事|点事|去处|玩法)|(?:做点|玩)什么/.test(q)
  );
  const personalized =
    /\b(?:based on (?:my (?:interests|hobbies|preferences)|what i (?:like|enjoy))|(?:suits?|fits?) my (?:interests|hobbies|taste))\b/i.test(
      input
    ) &&
    /\b(?:activity|activities|something to do|what (?:should|can|could) i do)\b/i.test(input) &&
    !/\b(?:food|eat|recipe|meal|dinner|cook|dish)\b/i.test(input);
  const question = input.replace(/[\s，,。！？!?]/g, '').replace(/^(?:请问|请告诉我)?(?:你(?:还)?(?:记得|知道))?/, '');
  const direct =
    /^(?:(?:what(?:['’]s| is| was)|do you remember) my favou?rite colou?r|what colou?r (?:do|did) i (?:like|prefer)(?: (?:best|most))?)[?？.!]*$/i.test(
      input.trim()
    ) ||
    /^我的?(?:现在|目前|以前|之前|原来|过去|曾经)?(?:最|更)?(?:喜欢|爱|偏爱|偏好)(?:的?颜色(?:是(?:什么|啥|哪(?:一)?种)(?:颜?色)?)?|(?:什么|啥|哪(?:一)?(?:种|个)?)颜?色)(?:吗|呢|来着)?$/.test(
      question
    );
  return {
    direct,
    broad,
    preference:
      other.find(
        q =>
          /喜欢|偏好|爱好|我的?兴趣|兴趣.*推荐|\bmy (?:favou?rite |previous )?(?:hobby|hobbies)\b/i.test(q) ||
          hobbyStatement(q)
      ) ??
      broad ??
      activity ??
      (personalized ? input : undefined),
    color: clauses.find(q => colorCue.test(q) && owner.test(q))
  };
}
