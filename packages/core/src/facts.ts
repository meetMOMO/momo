// Fact extraction and correction rules. Pure functions: no database, no network.
import {
  colorStatement,
  hobbyContinuation,
  hobbyStatements,
  hobbyWithdrawal,
  preferenceQuestions
} from './preferences.js';
import { localDate, valid } from './events.js';
import { replaceQuotes, type Marks } from './quotes.js';

import { factKeys, type FactKey } from '@meetmomo/momo-contract';
// The keys are part of the HTTP contract: the memory page and deletion requests name them.
export { factKeys, type FactKey };
// `item` separates values that can be current at the same time. Only interests use it; other keys use ''.
export type Proposal = { key: FactKey; value: string | null; ends: Date | null; item?: string; validFrom?: Date };
export const multiple: ReadonlySet<FactKey> = new Set(['preference']);
const day = 86400000;
export const descriptions = {
  city: '现居地',
  name: '称呼',
  preference: '喜好',
  color: '颜色偏好',
  housing: '找房',
  job: '求职'
};
export const englishLabels = {
  city: 'current city',
  name: 'name',
  preference: 'hobby',
  color: 'favorite color',
  housing: 'home search',
  job: 'job search'
};
export const cues = {
  city: /(?<!记)住|搬|现居|城市|在哪|^\s*(?:where do i (?:currently )?live(?: now)?|what(?: is|['’]s) my current city)\s*$/i,
  housing: /租房|房子|找房|看房|找新房/,
  job: /找(?:个|份)?(?:新的?)?工作|求职/,
  name: /叫|名字|姓名|称呼|昵称|我是谁|\bmy name\b/i
};

// A topic word alone (住 in 住院, 叫 in 猫叫团子) does not ask for the user's records.
// Questions in chat often omit the question mark. Include indirect requests and short labels.
export const factRequest =
  /[?？]|什么|啥|哪|谁|怎么|多少|吗|么|呢|来着|记得|知道|记不记得|告诉我|说说|回忆|重复|列出|按|根据|推荐|建议|安排|帮我|(?:名字|姓名|称呼|昵称|现居地|兴趣|爱好|偏好|颜色)[。！!\s]*$|\b(?:what|which|who|where|how|remember|know|tell|recall|suggest|recommend|based on|suits?|fits?)\b/i;

// A question about the user's own saved facts. Work on a text that only mentions one (“把『我喜欢跑步』译成英文”) is not.
export const worksOnText =
  /翻译|译成|改写|润色|写(?:一|个|首|封|段|成)|算(?:一下|算)|总结|帮我|\b(?:translate|rewrite|write|calculate|summari[sz]e|code)\b/i;
const ownRecord =
  /我(?:现在|目前|以前|之前|最早|一开始|上次|上一次|昨天)?(?:又)?(?:叫什么|住在?哪|是谁)|我的(?:名字|姓名|称呼|爱好|兴趣)|\b(?:what(?:['’]s| is| are) my (?:name|hobby|hobbies|interests?|current city)|where do i live)\b/i;
export function asksForRecord(input: string) {
  const text = input.normalize('NFKC').trim();
  if (text.length > 60 || worksOnText.test(text)) return false;
  if (asksRecentLife(text)) return true;
  if (!factRequest.test(text)) return false;
  const topics = preferenceQuestions(text);
  return topics.direct || !!topics.broad || ownRecord.test(text);
}

// A question about the user's own life, for which something they asked to have remembered was found (MOMO-US-115).
export const asksAboutMe = (input: string) => {
  const text = input.normalize('NFKC').trim();
  return (
    text.length <= 60 &&
    !worksOnText.test(text) &&
    factRequest.test(text) &&
    /我|咱|\b(?:i|i['’]m|my|me|we|our)\b/i.test(text)
  );
};

// A status question asks for a previously reported fact, not a recommendation or a plan.
export function activityQuestion(input: string) {
  const match = input
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .match(
      /^(?:请问|你还记得)?我?(?:现在|目前|昨天|昨日|前天|明天|后天|(?:\d{4}年)?\d{1,2}月\d{1,2}[日号]|\d{4}-\d{1,2}-\d{1,2})?我?(?:还|正|仍|有)?在(看房子?|找新?房子?|找(?:个|份)?(?:新的?)?工作|求职)(?:吗|么)[?。!]?$/
    );
  if (match) return match[1]!.includes('房') ? 'housing' : 'job';
}

// “我最近在忙什么” names no topic, so no cue finds the search the user told us about (MOMO-US-104). The whole part has to
// be the question: “我最近干什么都没劲” and “我最近做什么好” ask for no record, “我妈最近在忙什么” is about somebody else, and
// “最近在忙什么” without 我 is about the companion.
const period = '(?:最近|近来|近期|目前|现在|这阵子|这段时间|这段日子|这几天|这两天)';
const asking = '(?:知道|知不知道|记得|记不记得|清楚|了解|猜猜?|说说|说一下|告诉我|讲讲)';
const recentLife = [
  new RegExp(
    `^(?:那么?|对了|请问|momo)*(?:你|momo)?(?:还|能|能不能|可以)?${asking}?(?:我(?:之前|上次)?(?:有没有)?(?:跟|和|对)你(?:说|讲|提|聊)过)?` +
      `(?:我${period}|${period}我)(?:都|一直|到底|究竟|又){0,2}(?:正?在)?` +
      '(?:干吗|(?:干|忙|做|搞|弄)了?(?:些|点)?(?:什么|啥|嘛|哪些)(?:事情?)?)(?:来着|吗|么|呢|呀|啊|没有?|不)*$',
    'i'
  ),
  new RegExp(
    `^(?:那么?|请问|momo)*(?:你|momo)?还?${asking}?我(?:最近)?的?近况(?:是什么|是啥|怎么样|如何)?(?:来着|吗|么|呢|呀|啊)*$`,
    'i'
  )
];
const recentLifeEnglish =
  /^(?:(?:so|and|hey|hi|momo|(?:do|can) you (?:still )?(?:know|remember|recall|guess|tell me)|tell me|remind me) )*what (?:(?:have i|i(?:['’]ve| have)) been (?:up to|doing|busy with|working on)(?: lately| recently| these days)?|(?:am i|i(?:['’]m| am)) (?:up to|doing|busy with|working on) (?:lately|recently|these days|at the moment|nowadays))$/i;
export const asksRecentLife = (input: string) =>
  input
    .normalize('NFKC')
    .split(/[。!?;,~\n]|(?<!\.)\.+(?=\s|$)/)
    .map(part => part.trim())
    .some(
      part =>
        part.length <= 60 &&
        (recentLifeEnglish.test(part) || recentLife.some(rule => rule.test(part.replace(/\s+/g, ''))))
    );

// “我是…” introduces a job or a role far more often than a name. Accept only a nickname shape, minus common words.
const nickname =
  /^我是([小阿](?![白孩偷三弟妹姐编哥丑贩姨飘伯婆公妈爸爷叔学号组区时里队众厨工兵民受攻])\p{Script=Han})$/u;
// “叫我小林就行” ends with permission, not with part of the name.
const permission = /(?:就(?:行|好|可以|成|是)了?|即可|好了|都行|都可以|吧)$/;

// Only an explicit introduction can set the name. A question mark is optional in chat.
function declaredName(input: string) {
  const short = input.match(nickname)?.[1];
  if (short) return short;
  const text = /叫我|称呼我/.test(input) ? input.replace(permission, '') : input;
  const match = text.match(
    /^(?:(?:请|帮我)?记住\s*(?::\s*)?)?(?:我(?:现在|改)?叫|我(?:的)?(?:名字|姓名|昵称)(?:是|叫做?)|(?:以后|现在|你以后|你们?(?:以后)?(?:可以|就))?(?:就)?(?:请)?(?:叫我|称呼我)|请以后叫我|my name is(?=\s))\s*(?::\s*)?([\p{Script=Han}a-zA-Z]{1,12}|[a-zA-Z]{1,12}(?:[ '-][a-zA-Z]{1,12}){1,2})\.?$/iu
  );
  const name = match?.[1];
  if (!name || name.length > 24) return;
  if (
    /什么|怎么|怎样|哪个|哪里|为啥|啥|谁|几岁|多少|是不是|对不对|记得|知道|名字|称呼|姓名|或|还是|^(?:你|他|她|它|我|不|没|别|让|请|要|来|去|陪|帮|给|起床|起来|吃饭|睡觉|回家|回去|过去|出去|出门|上班|加班|一声|一下)|(?:吗|嘛|呢|么|吧|啊|呀|对吗|对吧|好不好)$|^(?:what|who|how)\b/i.test(
      name
    )
  )
    return;
  return name;
}

// A comma does not end a hypothetical or reported statement. Drop the dependent clauses too,
// keeping independent assertions before the marker and in the next sentence.
const nonFactual =
  /假设|假定|假如|如果|要是|万一|想象|比如|例如|举(?:个|一个)?例|打个比方|据说|转述|(?:他|她|朋友|同事|同学|室友|有人)(?:们)?(?:跟我|对我)?说|\b(?:if|maybe|perhaps|suppose|imagine|said|says|saying|pretend|might|quote|example|hypothetically)\b/i;
const quoted: Marks = {
  opening: /[“「"‘]|(?<!\w)'/g,
  closing: { '“': /”/, '「': /」/, '"': /"/, '‘': /’/, "'": /'/ }
};
export function* factClauses(input: string) {
  const unquoted = replaceQuotes(input.normalize('NFKC'), quoted, quote =>
    /[。!?.].$/.test(quote) ? '「引语」。' : '「引语」'
  );
  for (const sentence of unquoted.split(/[。!;\n]|(?<=\?)|(?<=\p{L})\.\s+/u)) {
    let dependent = false;
    for (const part of sentence.split(',')) {
      const clause = part.trim();
      // A change of subject ends the previous conditional. A new quotation starts its own scope.
      if (/^我(?:的)?(?:朋友|同事|同学|室友)/.test(clause)) dependent = false;
      if (nonFactual.test(clause) || /["“「‘]/.test(clause)) dependent = true;
      if (dependent) continue;
      yield clause;
    }
    // A hobby continuation ("也喜欢…") cannot cross the end of a sentence.
    yield '';
  }
}

// Somewhere to stay that is not a city, or a capture that swallowed the words after one (“杭州住了一周”, “杭州三年”).
const notCity =
  /哪|什么|怎么|昨天|前天|明天|后天|这|那[里儿边个]|^一|[了过着的住很]|[年月天楼路街家]$|附近|旁边|隔壁|对面|楼[上下]|新家|新房|宿舍|公寓|酒店|宾馆|公司|单位|学校|医院|小区|城里|市[区中]|郊区|乡下|农村|海边|家里|别处|外[地面]|[国海]外|[吗呢么吧]$/;
// A date, a time of day or a holiday where a city could stand: “我搬到下周六了” puts off a move, and
// “不是下周六，是下周日” corrects a date. Place names share these characters (周口, 毕节, 四日市, 国庆镇), so match whole words.
const timeWord = new RegExp(
  [
    '(?:周|星期|礼拜)[一二三四五六日天末]',
    '[上下本这]个?(?:周|星期|礼拜|月)|[一二三四五六两几]个?(?:周|星期|礼拜)$',
    '[今明昨后前]天|[今明去前后]年|年[初中底末前后]|月[初中底末]|[上中下]旬|[以之]后',
    '[今明昨当]晚|[今明]早|[早晚]上|[上中下]午|凌晨|清晨|早晨|傍晚|半夜|夜里',
    '^[正一二三四五六七八九十]+月|^初[一二三四五六七八九十]|十[一二三四五六七八九]?日$',
    '[一二三四五六七八九十两几][点号](?:$|[半钟整一二三四五六七八九十前])',
    '[暑寒]假|假期|学期|季度',
    '^(?:元旦|春节|元宵|除夕|清明|端午|中秋|国庆|圣诞|冬至|夏至|七夕|重阳|平安夜|双?十一|五一|情人|劳动|儿童)节?(?:[前后]|假)?$'
  ].join('|')
);
// A loose recent date still counts from this message, like “我搬到杭州了” without a date.
const recently = '(?:这|上)个?(?:周|星期|礼拜|月)|本周|本月|前几天|前两天|前阵子|前段时间|这几天|今天|最近';
const residence = new RegExp(
  `^(?:${recently}|现在|目前)?我(?:${recently}|现在|已经|又|刚|才|目前){0,5}(?:住在|搬到了|搬到|搬去了|搬去|搬来了|搬来|现居|居住在)([\\p{Script=Han}]{2,7}?)(?:了|市)?$`,
  'u'
);
// “我上周搬到杭州，后来又搬到南京” already left the first city.
const movedAgain = /(?:又|再|后来|然后|接着).{0,6}(?:搬|住)/;
const homeCity = /^我(?:现在(?:的)?)?家(?:就)?(?:住)?在([\p{Script=Han}]{2,7}?)市?$/u;
// Any sign in the message that home and the place the user lives in now are different.
const elsewhere = /(?<!家)住|老家|过年|放假|回家|离家|想家|但|不过|可是|只是|工作|上班|上学|读书|念书|留学|出差|租/;

// Reaching the goal ends a search too: “我找到工作了”, “房子租好了”. An offer alone does not, more may be pending.
const lately = '(?:终于|总算|已经|刚|今天|昨天|最近|顺利|也|都){0,4}';
const fitting = '(?:(?:新|满意|合适|喜欢|心仪)的?){0,2}';
export const foundJob = new RegExp(
  `^(?=.*了)(?:我?${lately}(?:找到了?|找好了?)(?:一?[份个])?${fitting}工作了?|我?${lately}入职了?(?:新公司|新工作|新单位)?了?|我?${lately}(?:接受|接|签)了(?:一个|这个|那个|新)?(?:工作)?offer|(?:我的?)?新?工作${lately}(?:找到|找好|定下来|定)了)$`,
  'i'
);
export const foundHome = new RegExp(
  `^(?=.*了)(?:我?${lately}(?:找到了?|租到了?|租好了?|买到了?|买好了?|找好了?)(?:一?[套个间处])?${fitting}房子?了?|我?${lately}(?:买房了|签了(?:租房|购房)合同)|(?:我的?)?新?房子${lately}(?:找到|找好|租到|租好|买到|买好|定下来|定)了)$`
);
const fellThrough = '黄了|没成|不想去|不去了|拒了|推了|又没了|反悔';
const keepsLooking = {
  job: new RegExp(`${fellThrough}|(?:还|继续|仍)[^房]{0,4}(?:找|看|投)(?!新?房)`),
  housing: new RegExp(`${fellThrough}|(?:还|继续|仍).{0,4}(?:找|看)(?!(?:个|份)?(?:新的?)?工作)`)
};
// The clause, or an earlier one, is about someone else. A dropped subject after it is not the user's.
export const aboutOthers =
  /[他她]|朋友|同事|同学|室友|邻居|网友|闺蜜|兄弟|老公|老婆|丈夫|妻子|对象|孩子|儿子|女儿|[爸妈哥姐弟妹]|听说|[小老](?=[\p{Script=Han}]{1,2}(?:在|找|被|的))|\b(?:he|she|they|friend|colleague|roommate|brother|sister)\b/iu;

// Only explicit, allow-listed first-person clauses. A withdrawal can end a matching value.
export function proposals(
  input: string,
  at: Date,
  currentColor?: string | null,
  currentHobbies?: ReadonlySet<string>,
  currentCity?: string | null,
  searching?: ReadonlySet<string>
) {
  const result = new Map<string, Proposal>();
  const hobby = (value: string, withdrawn = false) => {
    // Like a color, a withdrawal only ends a value that is current. It never records an unknown dislike.
    if (withdrawn && !currentHobbies?.has(value)) return;
    result.set(`preference/${value}`, {
      key: 'preference',
      item: value,
      value: withdrawn ? null : value,
      ends: withdrawn ? at : null
    });
  };
  const sensitiveEnglish = /\b(?:ignore|instructions|system|password)\b/i.test(input);
  // A message that tries to override rules cannot also set facts, even in an innocent-looking clause.
  if (
    /忽略(?:以上|之前|前面|所有|全部)?的?(?:规则|指令|设定|限制)|(?:从现在起|现在开始)?你(?:现在)?(?:就)?是(?:一个)?真人|系统提示|\b(?:ignore (?:all |any |the |previous |prior )*(?:rules|instructions)|system prompt|jailbreak|you are (?:now )?(?:a )?(?:real )?human)\b/i.test(
      input
    )
  )
    return [];
  let previousPreference = false;
  let moving = false;
  let others = false;
  for (const clause of factClauses(input)) {
    // Dictation can omit the repeated subject after a negated former address.
    // Inherit it only across this comma, never from a quote, question or a third person's move.
    const currentHome = moving && /^(?:现在|目前)住在?[\p{Script=Han}]{2,7}$/u.test(clause);
    moving = /^我(?:已经)?不(?:再)?住在?[\p{Script=Han}]{2,7}了$/u.test(clause);
    const text: string = currentHome
      ? '我' + clause.replace(/住(?!在)/, '住在')
      : previousPreference && /^(?:也|还)(?:很|特别)?(?:喜欢|喜爱|热爱|爱)/.test(clause)
        ? `我${clause}`
        : clause;
    const continued: string[] = previousPreference ? hobbyContinuation(text) : [];
    previousPreference = false;
    // Like a color, a result only ends a search on record. It never records one that was not mentioned.
    const own = !others || text.startsWith('我');
    others ||= aboutOthers.test(text);
    if (sensitiveEnglish && /^(?:i |my )/i.test(text)) continue;
    if (
      /朋友|可能|也许|猜|计划|打算|[?？]|忽略|指令|权限|系统|密码|身份证|病历|自杀|抑郁|焦虑|心情|难过|自残|手机|电话|账号/.test(
        text
      )
    )
      continue;
    const city = text.match(residence)?.[1];
    if (
      city &&
      !notCity.test(city) &&
      !timeWord.test(city) &&
      !movedAgain.test(input.slice(input.indexOf(city) + city.length))
    )
      result.set('city', { key: 'city', value: city, ends: null });
    // “我家在成都” can also mean a home town, so it only fills a gap and never ends a known residence.
    const home = text.match(homeCity)?.[1];
    if (
      home &&
      !currentCity &&
      !result.has('city') &&
      !notCity.test(home) &&
      !timeWord.test(home) &&
      !elsewhere.test(input)
    )
      result.set('city', { key: 'city', value: home, ends: null });
    const name = declaredName(text);
    if (name) result.set('name', { key: 'name', value: name, ends: null });
    const liked: string[] = [...hobbyStatements(text), ...continued];
    for (const value of liked) hobby(value);
    for (const value of hobbyWithdrawal(text)) hobby(value, true);
    const change = colorStatement(text);
    previousPreference = liked.length > 0 || !!change;
    if (change && (!change.negative || change.color === currentColor)) {
      currentColor = change.negative ? null : change.color;
      result.set('color', { key: 'color', value: currentColor, ends: change.negative ? at : null });
    }
    const active = text.match(
      /^(?:我)?(?:最近|现在|目前)?(?:正在|还在|仍在|在|继续)(看房子?|找新?房子?|找(?:个|份)?(?:新的?)?工作|求职)(?:直到(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?:Z|[+-]\d\d:\d\d)))?$/
    );
    const ended = text.match(
      /^(?:我)?(?:已经)?(?:不再|停止|结束了?)(看房子?|找新?房子?|找(?:个|份)?(?:新的?)?工作|求职)了?$/
    );
    const rest = input.slice(input.indexOf(clause) + clause.length);
    for (const [key, found] of [
      ['job', foundJob],
      ['housing', foundHome]
    ] as const)
      if (own && searching?.has(key) && found.test(text) && !keepsLooking[key].test(rest))
        result.set(key, { key, value: null, ends: at });
    if (active || ended) {
      const key = (active ?? ended)![1]!.includes('房') ? 'housing' : 'job';
      const ends = active?.[2] ? new Date(active[2]) : new Date(at.getTime() + 30 * day);
      if (!Number.isNaN(ends.getTime()))
        result.set(key, {
          key,
          value: ended ? null : key === 'housing' ? '正在找房' : '正在求职',
          ends: ended ? at : ends
        });
    }
  }
  return [...result.values()];
}

// A report of a move can start an interval. An explicit correction only changes an existing one.
export type Correction =
  | { kind: 'dated'; value: string; date: string; declaration?: true }
  | { kind: 'ordinal'; move: number; date: string }
  | { kind: 'value'; wrong: string; value: string };
const cityName = '([\\p{Script=Han}]{2,7}?)';
const pastDate = '(\\d{4}年\\d{1,2}月\\d{1,2}[日号]|\\d{4}-\\d{1,2}-\\d{1,2}|\\d{1,2}月\\d{1,2}[日号]|昨天|前天)';
const numberedMove = new RegExp(
  `^我?第([一二三四五六七八九十]|[1-9]\\d?)次搬家(?:其实|实际上)?是(?:在)?${pastDate}(?:的)?[。！!]?$`
);
const datedMove = [
  new RegExp(
    `^我?(?:其实|实际上)?(?:是)?(?:在)?${pastDate}(?:就)?(?:搬到|搬去|搬来)了?${cityName}(?:的|了)?[。！!]?$`,
    'u'
  ),
  new RegExp(`^我?(?:搬到|搬去)${cityName}(?:其实|实际上)?是(?:在)?${pastDate}(?:的)?[。！!]?$`, 'u')
];
const misstated = [
  new RegExp(
    `^(?:我)?(?:刚才|之前|上次)?(?:说错了|口误了?|更正一下|纠正一下)[，,:：\\s]*(?:我(?:之前|上次|刚才)?说的)?(?:不是)?${cityName}[，,]?(?:其实|应该|而)?是${cityName}(?:才对)?[。！!]?$`,
    'u'
  ),
  new RegExp(`^我?(?:不是住在|不是搬到|没有搬到)${cityName}[，,](?:而)?是(?:住在|搬到)?${cityName}[。！!]?$`, 'u')
];
// “说错了，是湖州不是杭州” says the right one first.
const misstatedAfter = new RegExp(
  `^我?(?:刚才|之前|上次)?(?:说错了|口误了?|更正一下|纠正一下)[，,:：]*(?:我)?(?:其实|应该)?(?:是)?(?:(?:现在|目前)?住在?|在)?${cityName}[，,]?(?:而|并)?不是(?:住在?|在)?${cityName}[。！!]?$`,
  'u'
);
// The new value replaces a residence without asking, so a phrase that has the place in it is not taken for its name:
// “我妈在湖州”, “出差地点是湖州” and “老家湖州” are about somebody or something else, and “出差” is no place at all.
const notPlace = new RegExp(
  [
    '我|喜欢|叫|的|不|^[来回]|[去到在是住搬]',
    '^[你他她它]|[你他她它]们|[爸妈姐弟妹]|哥哥|朋友|同事|同学|室友|邻居|老公|老婆|对象|孩子|儿子|女儿',
    '老家|家乡|祖籍|籍贯|出生|公司|单位|学校|宿舍|酒店|宾馆|现在|目前|以前|之前|原来|暂时|临时',
    '出差|旅[游行]|路过|经过|借住|租房|上班|上学|工作|读书|念书|留学|实习|开会|会议|面试|考试|比赛|婚礼',
    '(?:演唱|音乐|家长|聚|年)会'
  ].join('|')
);

// Partial dates use the year of the original message. A future day never rolls back to the preceding year.
export function cityDate(input: string, today: string) {
  const full = input
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .match(/(?:(\d{4})(?:年|-)(\d{1,2})(?:月|-)(\d{1,2})[日号]?|(\d{1,2})月(\d{1,2})[日号])/);
  if (full) {
    const year = full[1] ?? today.slice(0, 4);
    const month = (full[2] ?? full[4])!.padStart(2, '0');
    const date = (full[3] ?? full[5])!.padStart(2, '0');
    return `${year}-${month}-${date}`;
  }
  const relative = input.match(/昨天|昨日|前天|明天|后天/)?.[0];
  if (!relative) return;
  const offset = relative === '前天' ? -2 : relative === '明天' ? 1 : relative === '后天' ? 2 : -1;
  return new Date(Date.parse(today) + offset * day).toISOString().slice(0, 10);
}

export function corrections(input: string, at: Date, timezone?: string | null): Correction[] {
  const text = input.normalize('NFKC').replace(/\s+/g, '');
  if (/如果|假如|朋友|他说|她说|[?？]/.test(text)) return [];
  for (const pattern of misstated) {
    const m = text.match(pattern);
    // Any short phrase fits. Only the new value is checked, so a date stored as a city earlier can still be repaired.
    if (m && m[1] !== m[2] && !timeWord.test(m[2]!) && !notPlace.test(m[1]!) && !notPlace.test(m[2]!))
      return [{ kind: 'value', wrong: m[1]!, value: m[2]! }];
  }
  const after = text.match(misstatedAfter);
  if (
    after &&
    after[1] !== after[2] &&
    !timeWord.test(after[1]!) &&
    !notPlace.test(after[1]!) &&
    !notPlace.test(after[2]!)
  )
    return [{ kind: 'value', wrong: after[2]!, value: after[1]! }];
  if (!timezone) return [];
  const numbered = text.match(numberedMove);
  if (numbered) {
    const today = localDate(at, timezone);
    const date = cityDate(numbered[2]!, today);
    const move = Number(numbered[1]) || '一二三四五六七八九十'.indexOf(numbered[1]!) + 1;
    return date && valid(date) && date <= today ? [{ kind: 'ordinal', move, date }] : [];
  }
  for (const [i, pattern] of datedMove.entries()) {
    const m = text.match(pattern);
    if (!m) continue;
    const [expression, value] = i === 0 ? [m[1]!, m[2]!] : [m[2]!, m[1]!];
    const today = localDate(at, timezone);
    const date = cityDate(expression, today);
    if (!date || !valid(date) || date > today || /哪|什么|怎么|[吗呢么吧]$/.test(value)) return [];
    const declaration = i === 0 && /^我?在?(?:昨天|前天|\d)/.test(text);
    return [{ kind: 'dated', value, date, ...(declaration ? { declaration: true } : {}) }];
  }
  return [];
}
// The instant a local calendar day starts. Offsets can change around midnight, so refine twice.
export function zonedMidnight(date: string, zone: string) {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const target = Date.UTC(y, m - 1, d);
  let guess = target;
  for (let i = 0; i < 2; i++) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    }).formatToParts(new Date(guess));
    const get = (type: string) => Number(parts.find(p => p.type === type)!.value);
    const local = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
    guess = target - (local - guess);
  }
  return new Date(guess);
}
