import { sql } from 'drizzle-orm';
import type { Transaction } from './index.js';
import { colorStatement, englishPreference, hobbyStatement, preferenceQuestions } from './preferences.js';

export const factKeys = ['city', 'housing', 'name', 'preference', 'color', 'job'] as const;
export type FactKey = (typeof factKeys)[number];
export type Proposal = { key: FactKey; value: string | null; ends: Date | null };
export type Source = {
  id: string;
  user_id: string;
  conversation_id: string;
  input: string;
  source_no: number;
  data_version: number;
  memory_version: number;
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
export function proposals(input: string, at: Date, currentColor?: string | null) {
  const result = new Map<FactKey, Proposal>();
  // Splitting e.g. “If you ask, I like photography” or quoted speech at the
  // comma would turn someone else's words into a first-person declaration.
  const ambiguous =
    /\b(?:if|maybe|perhaps|suppose|imagine|said|says|saying|pretend|might|quote|example|hypothetically|ignore|instructions|system|password)\b|["“”「」]|(?:^|\s)['‘].+['’]|如果|假如|他说|她说|转述|例如/i.test(
      input
    );
  let previousPreference = false;
  for (const clause of input
    .normalize('NFKC')
    .split(/[，,。！!;；\n]/)
    .map(x => x.trim())) {
    const text: string = previousPreference && /^也喜欢/.test(clause) ? `我${clause}` : clause;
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
    const pref = hobbyStatement(text);
    if (pref) result.set('preference', { key: 'preference', value: pref, ends: null });
    const change = colorStatement(text);
    previousPreference = !!pref || !!change;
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

export async function queueFacts(tx: Transaction, t: Source, list: Proposal[], at: Date) {
  if (!list.length) return;
  for (const fact of list) {
    // A slower earlier turn may commit last. Bound both sides by the nearest source numbers.
    await tx.execute(
      sql`update facts set valid_until=least(valid_until,${at}) where user_id=${t.user_id} and fact_key=${fact.key} and source_no<${t.source_no} and (valid_until is null or valid_until>${at})`
    );
    await tx.execute(sql`insert into facts(user_id,turn_id,source_no,fact_key,value,state,valid_from,valid_until,consent_version)
      values(${t.user_id},${t.id},${t.source_no},${fact.key},${fact.value},${fact.value === null ? 'ended' : 'pending'},${at},
        least(${fact.ends}::timestamptz,(select min(valid_from) from facts where fact_key=${fact.key} and source_no>${t.source_no})),${t.memory_version})`);
  }
  await tx.execute(
    sql`insert into outbox(user_id,operation,reference,data_version,consent_version,schema_version) values(${t.user_id},'memory',${t.id},${t.data_version},${t.memory_version},${process.env.EMBER_EVENT_FORMAT === '2' ? 2 : 1})`
  );
}

export type Fact = {
  fact_key: FactKey;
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
    await tx.execute<Fact>(sql`select f.fact_key,f.value,f.source_no,f.turn_id,f.state,f.valid_from,f.valid_until,t.conversation_id
    from facts f join turns t on t.id=f.turn_id join accounts a on a.user_id=t.user_id join conversations c on c.id=t.conversation_id and c.revoked_at is null
    where a.memory and a.deleted_at is null and (t.state='committed' or (t.state='removed' and (t.received_at<=now()-interval '90 days' or exists(select 1 from deletions d where d.id=f.retained_by and f.source_no=any(d.sources) and d.fact_key<>f.fact_key and d.fact_key<>'all')))) and t.kind='normal'
    order by f.source_no desc`)
  ).rows;
  const seen = new Set<FactKey>();
  return facts.map(f => {
    const latest = !seen.has(f.fact_key);
    seen.add(f.fact_key);
    const age = at.getTime() - Date.parse(f.valid_from);
    const overdue = f.state === 'blocked' || (f.state === 'pending' && age > day);
    const active =
      latest && !overdue && f.value !== null && (!f.valid_until || Date.parse(f.valid_until) > at.getTime());
    const uncertain = (f.fact_key === 'preference' || f.fact_key === 'color') && age >= 180 * day;
    return { ...f, value: overdue ? null : f.value, overdue, active, uncertain, latest };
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
  for (const row of recent.reverse()) {
    for (const p of proposals(row.input, at, temporary.get('color'))) temporary.set(p.key, p.value);
  }
  const knownColor = enabled ? facts.find(f => f.fact_key === 'color' && f.active)?.value : temporary.get('color');
  const proposed = proposals(t.input, at, knownColor);
  const keys = new Set<FactKey>(proposed.map(p => p.key));
  // A previous answer can repeat a superseded value even if retrieval itself is correct.
  const excludeFromHistory = new Set<FactKey>(keys);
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
    const selected = candidates.find(f => (history ? !f.latest && !!f.value && !f.overdue : f.active));
    const value = current ? current.value : enabled ? selected?.value : temporary.get(key);
    // For a broad question include the known preferences without listing missing categories.
    if (
      question === topics.broad &&
      !value &&
      !candidates[0]?.overdue &&
      (key === 'color' || (key === 'preference' && knownColor && !history))
    )
      continue;
    keys.add(key);
    if (key === 'name' && !history) userName = null;
    if (candidates[0]?.overdue && !current) {
      context.push(
        en ? `Could you confirm your ${englishLabels[key]} again?` : `关于${descriptions[key]}，能请你重新确认一下吗？`
      );
      continue;
    }
    if (enabled && key === 'city' && !current) {
      const answer = cityHistory(question, candidates, at, timezone);
      if (answer || candidates.length > 1) excludeFromHistory.add(key);
      if (answer) {
        context.push(answer);
        continue;
      }
    }
    if (key === 'name' && !history) userName = value ?? null;
    if (selected?.uncertain && !current && !history)
      context.push(en ? 'Is that still your preference?' : '这个偏好现在还适用吗？');
    else if (en) {
      if (!value) context.push(`I don’t know your ${history ? 'previous ' : ''}${englishLabels[key]} yet.`);
      else if (key === 'preference' || key === 'color')
        context.push(`You mentioned that you ${history ? 'used to like' : 'like'} ${englishPreference(value)}.`);
      else context.push(`You said your ${englishLabels[key]} ${history ? 'was' : 'is'} ${value}.`);
    } else if (key === 'color' && value) context.push(`你${history ? '以前' : ''}提过自己喜欢${value}。`);
    else if (key === 'color' && !current && topics.direct)
      context.push(`我还不确定你${history ? '以前' : ''}喜欢什么颜色。`);
    else if (value && key === 'preference' && !history) context.push(`你提过自己喜欢${value}。`);
    else if (value)
      context.push(
        `${history ? '你以前提到过' : '你提到的'}${key === 'city' && history ? '居住地' : descriptions[key]}是${value}。`
      );
    else if (/[?？]|哪|什么|记得|\b(?:what|do you remember)\b/i.test(t.input))
      context.push(`我没有可以确认的${descriptions[key]}记录。`);
  }
  return {
    context,
    userName,
    colorOnly: topics.direct,
    excludeFromHistory,
    keys: [...keys],
    proposals: enabled ? proposed : []
  };
}
