// Fact extraction and correction rules. Pure functions: no database, no network.
import { colorStatement, hobbyContinuation, hobbyStatements, hobbyWithdrawal } from './preferences.js';
import { localDate, valid } from './events.js';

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
  housing: /租房|房子|找房/,
  job: /找工作|求职/,
  name: /叫|名字|姓名|称呼|昵称|我是谁|\bmy name\b/i
};

// A topic word alone (住 in 住院, 叫 in 猫叫团子) does not ask for the user's records.
// Questions in chat often omit the question mark. Include indirect requests and short labels.
export const factRequest =
  /[?？]|什么|啥|哪|谁|怎么|多少|吗|么|呢|来着|记得|知道|记不记得|告诉我|说说|回忆|重复|列出|按|根据|推荐|建议|安排|帮我|(?:名字|姓名|称呼|昵称|现居地|兴趣|爱好|偏好|颜色)[。！!\s]*$|\b(?:what|which|who|where|how|remember|know|tell|recall|suggest|recommend|based on|suits?|fits?)\b/i;

// A status question asks for a previously reported fact, not a recommendation or a plan.
export function activityQuestion(input: string) {
  const match = input
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .match(
      /^(?:请问|你还记得)?我?(?:现在|目前|昨天|昨日|前天|明天|后天|(?:\d{4}年)?\d{1,2}月\d{1,2}[日号]|\d{4}-\d{1,2}-\d{1,2})?我?(?:还|正|仍|有)?在(找房子?|找工作|求职)(?:吗|么)[?。!]?$/
    );
  if (match) return match[1]!.startsWith('找房') ? 'housing' : 'job';
}

// Only an explicit introduction can set the name. A question mark is optional in chat.
function declaredName(text: string) {
  const match = text.match(
    /^(?:(?:请|帮我)?记住\s*:?\s*)?(?:我(?:现在|改)?叫|我(?:的)?(?:名字|姓名|昵称)(?:是|叫做?)|(?:以后|现在)?(?:请)?(?:叫我|称呼我)|请以后叫我|my name is\s+)\s*[:]?\s*([\p{Script=Han}a-zA-Z]{1,12}|[a-zA-Z]{1,12}(?:[ '-][a-zA-Z]{1,12}){1,2})\.?$/iu
  );
  const name = match?.[1];
  if (!name || name.length > 24) return;
  if (
    /什么|怎么|怎样|哪个|哪里|为啥|啥|谁|几岁|多少|是不是|对不对|记得|知道|名字|称呼|姓名|^(?:你|他|她|它|我|不|没|别|让|请|要)|(?:吗|嘛|呢|么|吧|啊|呀|对吗|对吧|好不好)$|^(?:what|who|how)\b/i.test(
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
export function* factClauses(input: string) {
  const unquoted = input
    .normalize('NFKC')
    .replace(/“[^”]*”|「[^」]*」|"[^"]*"|‘[^’]*’|(?<!\w)'[^']*'/g, quote =>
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

// Only explicit, allow-listed first-person clauses. A withdrawal can end a matching value.
export function proposals(input: string, at: Date, currentColor?: string | null, currentHobbies?: ReadonlySet<string>) {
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
  for (const clause of factClauses(input)) {
    // Dictation can omit the repeated subject after a negated former address.
    // Inherit it only across this comma, never from a quote, question or a third person's move.
    const currentHome = moving && /^(?:现在|目前)住在?[\p{Script=Han}]{2,7}$/u.test(clause);
    moving = /^我(?:已经)?不(?:再)?住在?[\p{Script=Han}]{2,7}了$/u.test(clause);
    const text: string = currentHome
      ? '我' + clause.replace(/住(?!在)/, '住在')
      : previousPreference && /^(?:也|还)喜欢/.test(clause)
        ? `我${clause}`
        : clause;
    const continued: string[] = previousPreference ? hobbyContinuation(text) : [];
    previousPreference = false;
    if (sensitiveEnglish && /^(?:i |my )/i.test(text)) continue;
    if (
      /朋友|可能|也许|猜|计划|打算|[?？]|忽略|指令|权限|系统|密码|身份证|病历|自杀|抑郁|焦虑|心情|难过|自残|手机|电话|账号/.test(
        text
      )
    )
      continue;
    const city = text.match(
      /^我(?:现在|最近|已经|刚刚|刚|目前)?(?:住在|搬到了|搬到|搬去|搬来了|现居|居住在)([\p{Script=Han}]{2,7}?)(?:了|市)?$/u
    );
    if (city && !/哪|什么|怎么|昨天|前天|明天|后天|[吗呢么吧]$/.test(city[1]!))
      result.set('city', { key: 'city', value: city[1]!, ends: null });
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
      /^(?:我)?(?:最近|现在|目前)?(?:正在|还在|仍在|在|继续)(找房子?|找工作|求职)(?:直到(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?:Z|[+-]\d\d:\d\d)))?$/
    );
    const ended = text.match(/^(?:我)?(?:已经)?(?:不再|停止|结束了?)(找房子?|找工作|求职)了?$/);
    if (active || ended) {
      const key = (active ?? ended)![1]!.startsWith('找房') ? 'housing' : 'job';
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
    if (m && m[1] !== m[2]) return [{ kind: 'value', wrong: m[1]!, value: m[2]! }];
  }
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
