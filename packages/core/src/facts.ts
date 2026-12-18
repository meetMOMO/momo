// Fact extraction and correction rules. Pure functions: no database, no network.
import { colorStatement, hobbyContinuation, hobbyStatements, hobbyWithdrawal } from './preferences.js';

import { factKeys, type FactKey } from '@meetmomo/momo-contract';
// The keys are part of the HTTP contract: the memory page and deletion requests name them.
export { factKeys, type FactKey };
// `item` separates values that can be current at the same time. Only interests use it; other keys use ''.
export type Proposal = { key: FactKey; value: string | null; ends: Date | null; item?: string };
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
  city: /(?<!记)住|搬|现居|城市|在哪/,
  housing: /租房|房子|找房/,
  job: /找工作|求职/,
  name: /叫|名字|姓名|称呼|昵称|我是谁|\bmy name\b/i
};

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
  // Splitting e.g. “If you ask, I like photography” or quoted speech at the
  // comma would turn someone else's words into a first-person declaration.
  const ambiguous =
    /\b(?:if|maybe|perhaps|suppose|imagine|said|says|saying|pretend|might|quote|example|hypothetically|ignore|instructions|system|password)\b|["“”「」]|(?:^|\s)['‘].+['’]|如果|假如|他说|她说|转述|例如/i.test(
      input
    );
  // A message that tries to override rules cannot also set facts, even in an innocent-looking clause.
  if (
    /忽略(?:以上|之前|前面|所有|全部)?的?(?:规则|指令|设定|限制)|(?:从现在起|现在开始)?你(?:现在)?(?:就)?是(?:一个)?真人|系统提示|\b(?:ignore (?:all |any |the |previous |prior )*(?:rules|instructions)|system prompt|jailbreak|you are (?:now )?(?:a )?(?:real )?human)\b/i.test(
      input
    )
  )
    return [];
  let previousPreference = false;
  for (const clause of input
    .normalize('NFKC')
    .split(/[，,。！!;；\n]|(?<=[a-z])\.\s+/i)
    .map(x => x.trim())) {
    const text: string = previousPreference && /^(?:也|还)喜欢/.test(clause) ? `我${clause}` : clause;
    const continued: string[] = previousPreference ? hobbyContinuation(text) : [];
    previousPreference = false;
    if (ambiguous && /^(?:i |my )/i.test(text)) continue;
    if (
      /如果|要是|假如|他说|她说|朋友|据说|可能|也许|猜|计划|打算|假设|想象|[?？]|忽略|指令|权限|系统|密码|身份证|病历|自杀|抑郁|焦虑|心情|难过|自残|手机|电话|账号/.test(
        text
      )
    )
      continue;
    const city = text.match(
      /^我(?:现在|最近|已经|刚刚|刚|目前)?(?:住在|搬到了|搬到|搬去|搬来了|现居|居住在)([\p{Script=Han}]{2,7}?)(?:了|市)?$/u
    );
    if (city && !/哪|什么|怎么|[吗呢么吧]$/.test(city[1]!))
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

// Corrections to recorded city intervals. A dated move adjusts one boundary; a misstated city is replaced in place.
// Neither creates an extra move, and the original source of each interval is kept.
export type Correction =
  { kind: 'dated'; value: string; date: string } | { kind: 'value'; wrong: string; value: string };
const cityName = '([\\p{Script=Han}]{2,7}?)';
const pastDate = '(\\d{4}年\\d{1,2}月\\d{1,2}[日号]|\\d{1,2}月\\d{1,2}[日号]|昨天|前天)';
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
export function corrections(input: string, at: Date, timezone?: string | null): Correction[] {
  const text = input.normalize('NFKC').trim();
  if (/如果|假如|朋友|他说|她说|[?？]/.test(text)) return [];
  for (const pattern of misstated) {
    const m = text.match(pattern);
    if (m && m[1] !== m[2]) return [{ kind: 'value', wrong: m[1]!, value: m[2]! }];
  }
  if (!timezone) return [];
  for (const [i, pattern] of datedMove.entries()) {
    const m = text.match(pattern);
    if (!m) continue;
    const [expression, value] = i === 0 ? [m[1]!, m[2]!] : [m[2]!, m[1]!];
    const today = new Intl.DateTimeFormat('sv-SE', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(at);
    const relative = { 昨天: -1, 前天: -2 }[expression as '昨天' | '前天'];
    const full = expression.match(/^(?:(\d{4})年)?(\d{1,2})月(\d{1,2})/);
    const date =
      relative !== undefined
        ? new Date(Date.parse(today) + relative * day).toISOString().slice(0, 10)
        : full
          ? `${full[1] ?? today.slice(0, 4)}-${full[2]!.padStart(2, '0')}-${full[3]!.padStart(2, '0')}`
          : '';
    if (!Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date || date > today)
      return [];
    return [{ kind: 'dated', value, date }];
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
