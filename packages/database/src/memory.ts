import { sql } from 'drizzle-orm';
import type { Transaction } from './index.js';
import {
  colorStatement,
  englishPreference,
  hobbyContinuation,
  hobbyStatements,
  hobbyWithdrawal,
  preferenceQuestions
} from './preferences.js';

export const factKeys = ['city', 'housing', 'name', 'preference', 'color', 'job'] as const;
export type FactKey = (typeof factKeys)[number];
// `item` separates values that can be current at the same time. Only interests use it; other keys use ''.
export type Proposal = { key: FactKey; value: string | null; ends: Date | null; item?: string };
export const multiple: ReadonlySet<FactKey> = new Set(['preference']);
export type Source = {
  id: string;
  user_id: string;
  conversation_id: string;
  input: string;
  source_no: number;
  data_version: number;
  memory_version: number;
  received_at?: string;
};
const day = 86400000;
const descriptions = {
  city: '现居地',
  name: '称呼',
  preference: '喜好',
  color: '颜色偏好',
  housing: '找房',
  job: '求职'
};
const englishLabels = {
  city: 'current city',
  name: 'name',
  preference: 'hobby',
  color: 'favorite color',
  housing: 'home search',
  job: 'job search'
};
const cues = {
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
export async function applyCorrections(tx: Transaction, t: Source, list: Correction[], timezone?: string | null) {
  for (const c of list) {
    if (c.kind === 'value') {
      // Replace a misstated city in every interval that recorded it. The windows and sources stay.
      await tx.execute(sql`update memory_items set value=${c.value},retracted=${c.wrong},corrected_by=${t.id}
        where user_id=${t.user_id} and kind='fact' and key='city' and value=${c.wrong} and source_no<${t.source_no} and state in ('pending','confirmed')`);
      continue;
    }
    if (!timezone) continue;
    const start = zonedMidnight(c.date, timezone);
    const [stint] = (
      await tx.execute<{
        id: string;
        valid_from: string;
        valid_until: string | null;
      }>(sql`select id,valid_from,valid_until from memory_items
        where user_id=${t.user_id} and kind='fact' and key='city' and value=${c.value} and source_no<${t.source_no} and state in ('pending','confirmed')
        order by source_no desc limit 1`)
    ).rows;
    if (!stint || (stint.valid_until && Date.parse(stint.valid_until) <= start.getTime())) continue;
    const [before] = (
      await tx.execute<{ id: string; valid_from: string }>(sql`select id,valid_from from memory_items
        where user_id=${t.user_id} and kind='fact' and key='city' and id<>${stint.id} and valid_until=${stint.valid_from} order by source_no desc limit 1`)
    ).rows;
    // The boundary may only move within the neighbouring intervals. Anything else would invent a move.
    if (before && Date.parse(before.valid_from) >= start.getTime()) continue;
    await tx.execute(sql`update memory_items set valid_from=${start},corrected_by=${t.id} where id=${stint.id}`);
    if (before)
      await tx.execute(sql`update memory_items set valid_until=${start},corrected_by=${t.id} where id=${before.id}`);
  }
}

export async function queueFacts(tx: Transaction, t: Source, list: Proposal[], at: Date) {
  if (!list.length) return;
  for (const fact of list) {
    const item = fact.item ?? '';
    // A slower earlier turn may commit last. Bound both sides by the nearest source numbers.
    await tx.execute(
      sql`update memory_items set valid_until=least(valid_until,${at}) where user_id=${t.user_id} and kind='fact' and key=${fact.key} and item=${item} and source_no<${t.source_no} and (valid_until is null or valid_until>${at})`
    );
    await tx.execute(sql`insert into memory_items(user_id,turn_id,source_no,kind,key,item,value,state,valid_from,valid_until,consent_version)
      values(${t.user_id},${t.id},${t.source_no},'fact',${fact.key},${item},${fact.value},${fact.value === null ? 'ended' : 'pending'},${at},
        least(${fact.ends}::timestamptz,(select min(valid_from) from memory_items where kind='fact' and key=${fact.key} and item=${item} and source_no>${t.source_no})),${t.memory_version})`);
  }
  await tx.execute(
    sql`insert into outbox(user_id,operation,reference,data_version,consent_version,schema_version) values(${t.user_id},'memory',${t.id},${t.data_version},${t.memory_version},${process.env.MOMO_EVENT_FORMAT === '2' ? 2 : 1})`
  );
}

export type Fact = {
  fact_key: FactKey;
  item: string;
  value: string | null;
  state: string;
  source_no: number;
  turn_id: string;
  valid_from: string;
  valid_until: string | null;
  conversation_id: string;
};
export async function memoryList(tx: Transaction, at: Date) {
  const facts = (
    await tx.execute<Fact>(sql`select f.key as fact_key,f.item,f.value,f.source_no,f.turn_id,f.state,f.valid_from,f.valid_until,t.conversation_id
    from memory_items f join turns t on t.id=f.turn_id join accounts a on a.user_id=t.user_id join conversations c on c.id=t.conversation_id and c.revoked_at is null
    where f.kind='fact' and a.memory and a.deleted_at is null and (t.state='committed' or (t.state='removed' and (t.received_at<=now()-interval '90 days' or exists(select 1 from deletions d where d.id=f.retained_by and f.source_no=any(d.sources) and d.fact_key<>f.key and d.fact_key<>'all')))) and t.kind='normal'
    order by f.source_no desc,f.item desc`)
  ).rows;
  const seen = new Set<string>();
  return facts.map(f => {
    const version = `${f.fact_key}/${f.item}`;
    const latest = !seen.has(version);
    seen.add(version);
    const age = at.getTime() - Date.parse(f.valid_from);
    const overdue = f.state === 'blocked' || (f.state === 'pending' && age > day);
    const active =
      latest && !overdue && f.value !== null && (!f.valid_until || Date.parse(f.valid_until) > at.getTime());
    const uncertain = (f.fact_key === 'preference' || f.fact_key === 'color') && age >= 180 * day;
    // An unconfirmed or revoked value never resurfaces, not even as the label of a withdrawal.
    return { ...f, item: overdue ? '' : f.item, value: overdue ? null : f.value, overdue, active, uncertain, latest };
  });
}

type VisibleFact = Awaited<ReturnType<typeof memoryList>>[number];

// Inputs are already authorized, newest source first. Never substitute today's value for a gap.
function cityHistory(input: string, cities: VisibleFact[], at: Date, timezone?: string | null) {
  const first = /最早|最初|一开始/.test(input);
  const previous = /以前|之前|原来|过去|曾经|上一次|上次|搬家前/.test(input);
  const relative = input.match(/昨天|昨日|前天|明天/);
  const explicit = input.match(/(\d{4})(?:年|-)(\d{1,2})(?:月|-)(\d{1,2})[日号]?/);
  if (relative || explicit) {
    if (!timezone) return '没有可以确认的该日期居住地记录。需要先确认用户时区，不能用现居地推断。';
    const calendar = new Intl.DateTimeFormat('sv-SE', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    });
    const today = calendar.format(at);
    // Shift a calendar label, not the instant. A local day may span 23 or 25 hours.
    const offset = relative?.[0] === '前天' ? -2 : relative?.[0] === '明天' ? 1 : -1;
    const target = explicit
      ? `${explicit[1]}-${explicit[2]!.padStart(2, '0')}-${explicit[3]!.padStart(2, '0')}`
      : new Date(Date.parse(today) + offset * day).toISOString().slice(0, 10);
    if (explicit && (!Number.isFinite(Date.parse(target)) || new Date(target).toISOString().slice(0, 10) !== target))
      return '日期无效，请确认具体日期。';
    const values = new Set<string>();
    if (target <= today) {
      for (const city of cities) {
        if (!city.value || city.overdue || calendar.format(new Date(city.valid_from)) > target) continue;
        if (city.valid_until && calendar.format(new Date(Date.parse(city.valid_until) - 1)) < target) continue;
        values.add(city.value);
      }
    }
    if (values.size > 1) return `${target} 有多段居住记录，请先问清具体时段。`;
    return values.size
      ? `${target} 有记录的居住地是${[...values][0]}。`
      : `${target} 没有可以确认的居住地记录。不要猜测。`;
  }
  if (!first && !previous) return;
  const current = cities.find(f => f.active)?.value;
  const past = first ? cities.at(-1) : cities.find(f => !f.latest && f.value !== current);
  const label = first ? '最早有记录的居住地' : '上一次居住地';
  const answer = past?.value ? `${label}是${past.value}。` : `我没有可以确认的${label}记录。`;
  if (!/现在|目前|如今|现居/.test(input)) return answer;
  return answer + (current ? `现居地是${current}。` : '现居地没有可以确认的记录。');
}

// Join stored values for display. English renders each stored value; it never becomes a second source.
function list(values: string[], en: boolean) {
  const items = en ? values.map(englishPreference) : values;
  if (items.length < 2) return items[0]!;
  return en
    ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`
    : `${items.slice(0, -1).join('、')}和${items.at(-1)}`;
}

export async function buildContext(
  tx: Transaction,
  t: Source,
  enabled: boolean,
  at: Date,
  timezone?: string | null,
  options?: { language: 'zh-CN' | 'en'; question: string }
) {
  const en = options?.language === 'en';
  const subject = options?.question ?? t.input;
  let userName: string | null | undefined;
  const context: string[] = [];
  const sources = new Set<number>();
  const facts = enabled ? await memoryList(tx, at) : [];
  const recent = enabled
    ? []
    : (
        await tx.execute<{ input: string }>(
          sql`select input from turns where conversation_id=${t.conversation_id} and state='committed' and kind='normal' and removed_at is null and memory_version=${t.memory_version} and data_version=${t.data_version} and source_no<${t.source_no} order by source_no desc limit 8`
        )
      ).rows;
  // With memory off, replay only this conversation's authorized short-term window.
  const temporary = new Map<FactKey, string | null>();
  const temporaryHobbies = new Set<string>();
  for (const row of recent.reverse()) {
    for (const p of proposals(row.input, at, temporary.get('color'), temporaryHobbies)) {
      if (p.key !== 'preference') temporary.set(p.key, p.value);
      else if (p.value) temporaryHobbies.add(p.value);
      else temporaryHobbies.delete(p.item!);
    }
  }
  const knownColor = enabled ? facts.find(f => f.fact_key === 'color' && f.active)?.value : temporary.get('color');
  const knownHobbies = enabled
    ? new Set(facts.filter(f => f.fact_key === 'preference' && f.active).map(f => f.value!))
    : temporaryHobbies;
  const proposed = proposals(t.input, at, knownColor, knownHobbies);
  // Dates are read against the original message, never the time the task runs.
  const corrected = enabled ? corrections(t.input, t.received_at ? new Date(t.received_at) : at, timezone) : [];
  const keys = new Set<FactKey>(proposed.map(p => p.key));
  if (corrected.length) keys.add('city');
  // A previous answer can repeat a superseded value even if retrieval itself is correct.
  const excludeFromHistory = new Set<FactKey>(keys);
  const retracted = enabled
    ? (
        await tx.execute<{ retracted: string }>(
          sql`select distinct retracted from memory_items f join accounts a on a.user_id=f.user_id where f.kind='fact' and a.memory and f.retracted is not null`
        )
      ).rows.map(r => r.retracted)
    : [];
  for (const fact of facts) if (fact.latest && (!fact.active || fact.uncertain)) excludeFromHistory.add(fact.fact_key);
  // A historical question about one fact does not change the timeframe of the next question.
  const questions = subject.split(/[。！？!?.；;\n]/);
  const topics = preferenceQuestions(subject);
  if (topics.direct) {
    excludeFromHistory.add('color');
    excludeFromHistory.add('preference');
  }
  for (const key of factKeys) {
    const question =
      key === 'color'
        ? (topics.color ?? (keys.has(key) ? t.input : en ? undefined : topics.broad))
        : key === 'preference'
          ? topics.preference
          : questions.find(part => cues[key].test(part));
    if (!question) continue;
    // “之前告诉过你我叫什么” asks for the current name, “我之前叫什么” asks for the old one.
    const history =
      key === 'name'
        ? /(?:以前|之前|原来|过去|曾经)(?:的|是)?(?:叫|名字|姓名|称呼|昵称)/.test(question)
        : /以前|之前|原来|过去|曾经|\b(?:was my|did i|previous|used to)\b/i.test(question);
    if (
      key === 'name' &&
      !keys.has(key) &&
      /^(?:请问)?(?:你叫什么|你的?(?:姓名|名字|昵称)|(?:我该)?怎么称呼你)/.test(t.input.trim()) &&
      !/我叫|我的|我呢/.test(t.input)
    )
      continue;
    const candidates = facts.filter(f => f.fact_key === key);
    const current = proposed.find(f => f.key === key);
    // Each line records the stored sources it was built from, so a reviewer can trace every item.
    const say = (line: string) => {
      context.push(line);
      for (const f of candidates) if (f.value && !f.overdue) sources.add(f.source_no);
      if (current) sources.add(t.source_no);
    };
    const selected = candidates.find(f => (history ? !f.latest && !!f.value && !f.overdue : f.active));
    let value = current ? current.value : enabled ? selected?.value : temporary.get(key);
    let overdue = candidates[0]?.overdue;
    let uncertain = selected?.uncertain;
    if (multiple.has(key)) {
      // Several interests can be current. This turn's additions and withdrawals apply on top.
      const mine = proposed.filter(p => p.key === key);
      const fresh = enabled
        ? candidates
            .filter(f => f.active && !f.uncertain)
            .map(f => f.value!)
            .reverse()
        : [...knownHobbies];
      const now = new Set([...fresh, ...mine.flatMap(p => (p.value ? [p.value] : []))]);
      for (const p of mine) if (!p.value) now.delete(p.item!);
      const past = [
        ...new Set(candidates.filter(f => !f.active && f.value && !f.overdue && !now.has(f.value)).map(f => f.value!))
      ].reverse();
      const values = history ? past : [...now];
      value = values.length ? list(values, en) : null;
      uncertain = !mine.length && !values.length && candidates.some(f => f.active && f.uncertain);
      overdue = !values.length && !uncertain && candidates.some(f => f.latest && f.overdue);
    }
    // For a broad question include the known preferences without listing missing categories.
    if (
      question === topics.broad &&
      !value &&
      !overdue &&
      (key === 'color' || (key === 'preference' && knownColor && !history))
    )
      continue;
    keys.add(key);
    if (key === 'name' && !history) userName = null;
    if (overdue && !current) {
      say(
        en ? `Could you confirm your ${englishLabels[key]} again?` : `关于${descriptions[key]}，能请你重新确认一下吗？`
      );
      continue;
    }
    if (enabled && key === 'city' && !current) {
      const answer = cityHistory(question, candidates, at, timezone);
      if (answer || candidates.length > 1) excludeFromHistory.add(key);
      if (answer) {
        say(answer);
        continue;
      }
    }
    if (key === 'name' && !history) userName = value ?? null;
    if (uncertain && !current && !history) say(en ? 'Is that still your preference?' : '这个偏好现在还适用吗？');
    else if (en) {
      if (!value) say(`I don’t know your ${history ? 'previous ' : ''}${englishLabels[key]} yet.`);
      else if (key === 'preference' || key === 'color')
        say(
          `You mentioned that you ${history ? 'used to like' : 'like'} ${key === 'color' ? englishPreference(value) : value}.`
        );
      else say(`You said your ${englishLabels[key]} ${history ? 'was' : 'is'} ${value}.`);
    } else if (key === 'color' && value) say(`你${history ? '以前' : ''}提过自己喜欢${value}。`);
    else if (key === 'color' && !current && topics.direct) say(`我还不确定你${history ? '以前' : ''}喜欢什么颜色。`);
    else if (value && key === 'preference' && !history) say(`你提过自己喜欢${value}。`);
    else if (value)
      say(
        `${history ? '你以前提到过' : '你提到的'}${key === 'city' && history ? '居住地' : descriptions[key]}是${value}。`
      );
    else if (/[?？]|哪|什么|记得|\b(?:what|do you remember)\b/i.test(t.input))
      say(`我没有可以确认的${descriptions[key]}记录。`);
  }
  return {
    context,
    userName,
    colorOnly: topics.direct,
    excludeFromHistory,
    keys: [...keys],
    proposals: enabled ? proposed : [],
    corrections: corrected,
    retracted,
    timezone,
    sources: [...sources].sort((x, y) => x - y)
  };
}
