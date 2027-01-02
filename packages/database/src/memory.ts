import { sql } from 'drizzle-orm';
import {
  activityQuestion,
  askedDay,
  bareColor,
  colorInText,
  asksRecentLife,
  cityDate,
  corrections,
  cues,
  descriptions,
  englishLabels,
  cityInEnglish,
  englishPreference,
  factKeys,
  factRequest,
  inDoubt,
  likelyFacts,
  localDate,
  denies,
  mentions,
  misstatement,
  multiple,
  preferenceQuestions,
  proposals,
  simplified,
  spokeOfColor,
  withSubject,
  type Correction,
  type FactKey,
  type Proposal,
  valid,
  whose,
  zonedMidnight
} from '@meetmomo/momo-core';
import type { Transaction } from './index.js';
import { iso } from './time.js';

const day = 86400000;
export type Source = {
  id: string;
  user_id: string;
  conversation_id: string;
  input: string;
  source_no: number;
  data_version: number;
  memory_version: number;
  received_at?: string;
  message_at?: string | null;
  external_target?: string | null;
  remember?: string;
};
// Which cities a misstated one can be. Any two short phrases have the shape of two cities, “不是糖醋鱼，是红烧肉” too, so only one
// that is on record can have been wrong.
const misstatedCity = (
  t: Source,
  city: string
) => sql`user_id=${t.user_id} and kind='fact' and key='city' and value=${city}
  and source_no<${t.source_no} and state in ('pending','confirmed')`;
export async function knowsCity(tx: Transaction, t: Source, city: string) {
  return !!(await tx.execute(sql`select 1 from memory_items where ${misstatedCity(t, city)} limit 1`)).rowCount;
}
type CityCorrection = Exclude<Correction, { kind: 'ordinal' }> | { kind: 'source'; source: number; date: string };
export async function applyCorrections(tx: Transaction, t: Source, list: CityCorrection[], timezone?: string | null) {
  // Before a new correction can replace corrected_by, retain the earlier dependency (identifiers only).
  // This also covers corrections made before multiple sources were tracked.
  if (list.length)
    await tx.execute(sql`insert into memory_sources(user_id,item_id,turn_id,source_no)
      select f.user_id,f.id,c.id,c.source_no from memory_items f join turns c on c.id=f.corrected_by and c.user_id=f.user_id
      where f.user_id=${t.user_id} and f.kind='fact' and f.key='city' on conflict (item_id,turn_id) do nothing`);
  for (const c of list) {
    if (c.kind === 'value') {
      // Replace a misstated city in every interval that recorded it. The windows and sources stay.
      await tx.execute(
        sql`update memory_items set value=${c.value},retracted=${c.wrong},corrected_by=${t.id} where ${misstatedCity(t, c.wrong)}`
      );
      continue;
    }
    if (!timezone) continue;
    const start = zonedMidnight(c.date, timezone);
    const target = c.kind === 'source' ? sql`source_no=${c.source}` : sql`value=${c.value}`;
    const [stint] = (
      await tx.execute<{
        id: string;
        valid_from: string;
        valid_until: string | null;
      }>(sql`select id,valid_from,valid_until from memory_items
        where user_id=${t.user_id} and kind='fact' and key='city' and ${target} and source_no<${t.source_no} and state in ('pending','confirmed')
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
    const start = fact.validFrom ?? at;
    // A slower earlier turn may commit last. Bound both sides by the nearest source numbers.
    await tx.execute(
      sql`update memory_items set valid_until=least(valid_until,${start}) where user_id=${t.user_id} and kind='fact' and key=${fact.key} and item=${item} and source_no<${t.source_no} and (valid_until is null or valid_until>${start})`
    );
    await tx.execute(sql`insert into memory_items(user_id,turn_id,source_no,kind,key,item,value,state,created_at,valid_from,valid_until,consent_version)
      values(${t.user_id},${t.id},${t.source_no},'fact',${fact.key},${item},${fact.value},${fact.value === null ? 'ended' : 'pending'},${at},${start},
        least(${fact.ends}::timestamptz,(select min(valid_from) from memory_items where kind='fact' and key=${fact.key} and item=${item} and source_no>${t.source_no})),${t.memory_version})`);
  }
  await tx.execute(
    sql`insert into outbox(user_id,operation,reference,data_version,consent_version,schema_version) values(${t.user_id},'memory',${t.id},${t.data_version},${t.memory_version},${process.env.MOMO_EVENT_FORMAT === '2' ? 2 : 1})`
  );
}

// “说错了，我喜欢的是蓝色” (MOMO-US-119): the value before was never true, so it is not history. Its row keeps the wrong word
// only so that old messages with it stay out of later prompts.
export type Misstated = { key: FactKey; value: string };
export async function retireMisstated(tx: Transaction, t: Source, list: readonly Misstated[]) {
  for (const { key, value } of list)
    await tx.execute(sql`update memory_items set retracted=value,value=null,state='ended',corrected_by=${t.id}
      where user_id=${t.user_id} and kind='fact' and key=${key} and value=${value} and source_no<${t.source_no} and state in ('pending','confirmed')`);
}

// What a device heard waits for the user, in one item per message (MOMO-US-624). Nothing here changes a saved fact:
// neither its value nor its interval, and a withdrawal said to a device is not even proposed.
// Its state while it waits is `collecting`: the version before this one lists everything `proposed` and its page breaks
// on a kind it does not know, so the operator could not go back to it.
type Told = { key: FactKey; item: string; value: string; from: string; until: string | null };
export async function proposeTold(tx: Transaction, t: Source, list: Proposal[], at: Date) {
  const facts = list.flatMap(({ key, item, value, validFrom, ends }): Told[] =>
    value === null
      ? []
      : [
          {
            key,
            item: item ?? '',
            value,
            from: (validFrom ?? at).toISOString(),
            until: ends ? new Date(ends).toISOString() : null
          }
        ]
  );
  // What is saved already needs no decision, and what waits already needs no second one.
  const { rows } = await tx.execute<{ key: string; value: string }>(sql`select key,value from memory_items
    where user_id=${t.user_id} and kind='fact' and state in ('pending','confirmed') and (valid_until is null or valid_until>${at})
    union all select fact->>'key',fact->>'value' from memory_items m cross join lateral jsonb_array_elements(m.proposal->'facts') fact
      where m.user_id=${t.user_id} and m.kind='told' and m.state='collecting' and m.consent_version=${t.memory_version} and m.data_version=${t.data_version}`);
  const fresh = facts.filter(fact => !rows.some(({ key, value }) => key === fact.key && value === fact.value));
  if (!fresh.length) return;
  await tx.execute(sql`insert into memory_items(user_id,turn_id,source_no,kind,key,proposal,state,consent_version,data_version,created_at)
    values (${t.user_id},${t.id},${t.source_no},'told','told',${JSON.stringify({ facts: fresh })}::jsonb,'collecting',${t.memory_version},${t.data_version},${at})
    on conflict do nothing`);
}
// The user confirmed it. It becomes the same rows a typed message leaves, with the same source, so forgetting, exporting
// and answering need no second path.
export async function keepTold(
  tx: Transaction,
  t: { user_id: string; turn_id: string; source_no: number; consent_version: number },
  proposal: unknown,
  at: Date
) {
  for (const { key, item, value, from, until } of (proposal as { facts: Told[] }).facts) {
    const later = sql`select min(valid_from) from memory_items where user_id=${t.user_id} and kind='fact' and key=${key} and item=${item} and source_no>${t.source_no}`;
    await tx.execute(
      sql`update memory_items set valid_until=least(valid_until,${from}::timestamptz) where user_id=${t.user_id} and kind='fact' and key=${key} and item=${item}
        and source_no<${t.source_no} and (valid_until is null or valid_until>${from}::timestamptz)`
    );
    await tx.execute(sql`insert into memory_items(user_id,turn_id,source_no,kind,key,item,value,state,created_at,decided_at,valid_from,valid_until,consent_version)
      values(${t.user_id},${t.turn_id},${t.source_no},'fact',${key},${item},${value},'confirmed',${at},${at},${from}::timestamptz,
        least(${until}::timestamptz,(${later})),${t.consent_version}) on conflict do nothing`);
  }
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
// A message that only lost its text after 90 days still supports its facts. One the user removed does not, however long
// ago: it is in a deletion, or its text went before the 90 days were over, together with another conversation. What a
// deletion kept on purpose is marked with it. `stored`: also while long-term memory is off. Only the export asks for that.
export async function memoryList(tx: Transaction, at: Date, stored = false) {
  const facts = (
    await tx.execute<
      Fact & { created_at: string; changing: boolean }
    >(sql`select f.created_at,f.key as fact_key,f.item,f.value,f.source_no,f.turn_id,f.state,f.valid_from,f.valid_until,t.conversation_id,
      f.key='color' and exists(select 1 from memory_items w where w.user_id=f.user_id and w.kind='told' and w.state='collecting' and w.source_no>f.source_no
        and w.data_version=a.data_version and w.consent_version=a.memory_version and w.proposal @> '{"facts":[{"key":"color"}]}') as changing
    from memory_items f join turns t on t.id=f.turn_id join accounts a on a.user_id=t.user_id join conversations c on c.id=t.conversation_id and c.revoked_at is null
    where f.kind='fact' and not (f.value is null and f.retracted is not null) and (a.memory or ${stored}) and a.deleted_at is null and (t.state='committed' or (t.state='removed' and (
      (t.removed_at>=t.received_at+interval '90 days' and not exists(select 1 from deletions d where d.user_id=t.user_id and t.source_no=any(d.sources)))
      or exists(select 1 from deletions d where d.id=f.retained_by and f.source_no=any(d.sources) and d.fact_key<>f.key and d.fact_key<>'all')))) and t.kind='normal'
    order by f.source_no desc,f.item desc`)
  ).rows;
  const seen = new Set<string>();
  return facts.map(({ created_at, changing, ...f }) => {
    const version = `${f.fact_key}/${f.item}`;
    const latest = !seen.has(version);
    seen.add(version);
    const age = at.getTime() - Date.parse(f.valid_from);
    const overdue = f.state === 'blocked' || (f.state === 'pending' && at.getTime() - Date.parse(created_at) > day);
    const active =
      latest && !overdue && f.value !== null && (!f.valid_until || Date.parse(f.valid_until) > at.getTime());
    // “以后换成青色吧” waits for the user. Until then the color from before is not told as if nothing had been said.
    const uncertain = changing || ((f.fact_key === 'preference' || f.fact_key === 'color') && age >= 180 * day);
    // An unconfirmed or revoked value never resurfaces, not even as the label of a withdrawal.
    return {
      ...f,
      item: overdue ? '' : f.item,
      value: overdue ? null : f.value,
      valid_from: iso(f.valid_from),
      valid_until: iso(f.valid_until),
      overdue,
      active,
      uncertain,
      latest
    };
  });
}

// A city is kept by its Chinese name. An earlier turn in English has the other one.
const bothNames = (city: string) => [...new Set([city, cityInEnglish(city)])];

type VisibleFact = Awaited<ReturnType<typeof memoryList>>[number];

// What messages said about the user, oldest first, read one after the other as they were said.
type Statement = { key: FactKey; item: string; value: string | null; source_no: number };
const searches = ['job', 'housing'] as const;
// `own`: not said to a device, where somebody else may have spoken. `follows`: the message it came right after, unless it
// answers words of Momo's own.
type Spoken = { input: string; source_no: number; reply?: string | null; own?: boolean; follows?: number | null };
export const spokenLike = sql`remember='auto' as own,case when greeting_id is null then (select max(p.source_no) from turns p
  where p.user_id=turns.user_id and p.conversation_id=turns.conversation_id and p.source_no<turns.source_no) end as follows`;
// What a message puts right. “我喜欢的不是紫色，是蓝色” does when 紫色 is what is on record. Said of anything else it is only a
// sentence, and after “说错了” the color that is on record was still true before.
function putsRight(input: string, known: Iterable<string | null | undefined>) {
  const wrong = misstatement(input);
  return wrong && (wrong.slipped || [...known].some(value => value && denies(wrong, value))) ? wrong : undefined;
}
function statements(rows: readonly Spoken[], at: Date) {
  const now = new Map<FactKey, string | null>();
  const hobbies = new Set<string>();
  const told: Statement[] = [];
  const searching = () => new Set(searches.filter(key => now.get(key)));
  let shade: KnownColor | undefined;
  let last: Spoken | undefined;
  for (const row of rows) {
    const { source_no } = row;
    const before =
      last?.own && last.reply && last.source_no === row.follows ? { ...last, reply: last.reply } : undefined;
    const named = shade && row.own ? withColor(row.input, shade, before, at) : row.input;
    const input = putsRight(named, [now.get('name'), shade?.value, ...hobbies])?.text ?? named;
    last = row;
    const read = proposals(input, at, now.get('color'), hobbies, now.get('city'), searching(), now.get('name'));
    for (const { key, value, item = '' } of read) {
      if (key === 'color') {
        if (colorInText(input, shade?.value)) continue;
        shade = value ? { value, source_no } : undefined;
      }
      told.push({ key, item, value, source_no });
      if (key !== 'preference') now.set(key, value);
      else if (value) hobbies.add(value);
      else hobbies.delete(item);
    }
  }
  return { now, hobbies, searching, told, shade };
}

// What an earlier message may not bring back about a topic: values that are not true any more, each until it was replaced
// or ended. What is still true may be read again. With long-term memory off only the messages themselves tell.
export type Outdated = {
  saved?: { now: string[]; told: Statement[] };
  // For a question about it, also what is still true: 苏州 from before is no answer to where somebody lived yesterday, and a
  // favorite color does not belong in a suggestion of what to eat.
  any?: boolean;
  // A value that was never confirmed in time is not known here, so nothing can be compared with it.
  all?: boolean;
};
const stillSearching = {
  housing:
    /找(?!到).{0,4}房|看房|租房|\b(?:looking for|find|need) (?:a |an |the |my )?(?:new )?(?:apartment|flat|home|house|place|room)\b|\b(?:apartment|flat|home|house)[- ](?:hunt|search)/i,
  job: /找(?!到).{0,4}工作|求职|\b(?:looking for|find|need) (?:a |the )?(?:new )?job\b|\bjob[- ](?:hunt|search)/i
};
// 小雨 is how 王小雨 is spoken to, unless the new name ends like that too.
const givenName = (name: string, now: readonly string[]) =>
  /^\p{Script=Han}{3,4}$/u.test(name) && !now.some(value => value.endsWith(name.slice(-2))) ? [name.slice(-2)] : [];
const holds = (key: FactKey, value: string, text: string, now: readonly string[]) =>
  key === 'housing' || key === 'job'
    ? stillSearching[key].test(simplified(text))
    : [
        value,
        ...(key === 'city' ? bothNames(value) : key === 'name' ? givenName(value, now) : [englishPreference(value)])
      ].some(name => mentions(text.toLowerCase(), name.toLowerCase()));
// The messages to leave out of what the model is given, newest first like the rows. Only the words of a message and of its
// answer count: a later one carries the key of every fact the talk rests on, so that a deletion finds it, and most of
// those say nothing about the fact.
// `present`: as it was read, see `buildContext`.
export function outdatedTurns(
  rows: readonly (Spoken & { reply: string; used_keys: readonly string[] })[],
  topics: ReadonlyMap<FactKey, Outdated>,
  present: { input: string; source_no: number },
  at: Date
) {
  const left = new Set<number>();
  if (!topics.size || !rows.length) return left;
  const said = statements([...rows.toReversed(), present], at);
  for (const [key, { saved, any, all }] of topics) {
    const spoken = said.told.filter(s => s.key === key).reverse();
    const now = saved?.now ?? (key === 'preference' ? [...said.hobbies] : [said.now.get(key) ?? '']);
    const list = saved?.told ?? spoken;
    const old = ({ value }: Statement) => !!value && (any || !now.includes(value));
    const gone = list.flatMap((fact, i) => {
      const next = any ? undefined : list.slice(0, i).findLast(({ item }) => item === fact.item);
      return old(fact) ? [{ value: fact.value!, source_no: fact.source_no, until: next?.source_no ?? Infinity }] : [];
    });
    // Said here and never kept, or corrected since.
    for (const { value, source_no } of saved ? spoken.filter(old) : [])
      if (!list.some(fact => fact.value === value)) gone.push({ value: value!, source_no, until: Infinity });
    for (const { input, reply, source_no, used_keys } of rows)
      if (
        used_keys.includes(key) &&
        (all ||
          gone.some(
            ({ value, until, source_no: source }) =>
              source === source_no || (source_no < until && holds(key, value, `${input}\n${reply}`, now))
          ))
      )
        left.add(source_no);
  }
  return left;
}

// Current facts that “你记住了吗” or “你还记得我吗” can be about: those this conversation stated, or all of them. Restating a
// known fact stores nothing new, so a statement in this conversation also counts when its value was saved before.
export async function savedFacts(tx: Transaction, t: Source, at: Date, scope: 'conversation' | 'all') {
  const facts = (await memoryList(tx, at)).filter(f => f.active && !f.uncertain && f.value).reverse();
  if (scope === 'all' || !facts.length) return facts;
  const recent = (
    await tx.execute<{ input: string }>(
      sql`select input from turns where user_id=${t.user_id} and conversation_id=${t.conversation_id} and state='committed' and kind='normal' and removed_at is null
        and memory_version=${t.memory_version} and data_version=${t.data_version} and source_no<${t.source_no} order by source_no desc limit 8`
    )
  ).rows;
  const stated = recent.flatMap(row => proposals(row.input, at));
  return facts.filter(
    f => f.conversation_id === t.conversation_id || stated.some(p => p.key === f.fact_key && p.value === f.value)
  );
}

// Inputs are already authorized, newest source first. Never substitute today's value for a gap.
function datedHistory(
  input: string,
  key: 'city' | 'housing' | 'job',
  facts: VisibleFact[],
  at: Date,
  timezone?: string | null
) {
  const today = localDate(at, timezone ?? 'UTC');
  const target = askedDay(input, today);
  if (target) {
    if (!timezone) return '我还不能确定你指的是哪一天。你发消息时用的是哪个时区？';
    if (!valid(target)) return '这个日期无效，能再确认一下吗？';
    const calendar = new Intl.DateTimeFormat('sv-SE', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    });
    const values = new Set<string>();
    if (target <= today) {
      for (const fact of facts) {
        if (!fact.value || fact.overdue || calendar.format(new Date(fact.valid_from)) > target) continue;
        if (fact.valid_until && calendar.format(new Date(Date.parse(fact.valid_until) - 1)) < target) continue;
        values.add(fact.value);
      }
    }
    if (key !== 'city')
      return values.size
        ? `按你之前的说法，${target} 你${[...values][0]}。`
        : `${target} 没有可以确认的${descriptions[key]}记录。`;
    if (values.size > 1) return `${target} 有多段居住记录。你想问的具体时段是几点？`;
    return values.size ? `按你之前的说法，${target} 你住在${[...values][0]}。` : `${target} 没有可以确认的居住地记录。`;
  }
}

// A time gone by that names no day: 去年国庆, 三年前, 前几天, 春节, “我结婚前住哪”. What else the user tells of that time is not the
// question: “我去年搬到杭州了，你还记得我住哪吗”.
const sometime = new RegExp(
  [
    '前年|去年|旧年|[半一二两三四五六七八九十几多\\d](?:个?(?:年|月|周|星期|礼拜)|天)(?:多|半)?前|上个?(?:周|星期|礼拜|月)',
    '[一二三四五六七八九十\\d]月|\\d{4}年|那[时会天年阵]|当[时年]|(?:年|月)[初底末前]|前(?:几|两|些|一)(?:个月|[天日年周])|前(?:一?段|一?阵|不久)',
    '圣诞|平安夜|元旦|情人节|春节|过年|新年|除夕|元宵|跨年|国庆|中秋|端午|清明|劳动节|(?<![\\d一二三四五六七八九十])(?:五一|十一)(?![月点号日\\d])|[春夏秋冬]天|[暑寒]假|学期',
    '(?<!什么|啥|有|这|这个)时候|(?<![目眼以之此先提])前(?:我|就|都|是|还|又|住)|(?:小学|[初高]中|中学|大学|(?<![有这小平暂临同])时)(?:我|就|都|是|还){0,2}住'
  ].join('|')
);
const moveMade = (part: string) =>
  part.includes('搬') && /[了的]/.test(part.slice(part.indexOf('搬'))) && !/哪|什么/.test(part);
// “我上周告诉过你我住哪” says when it was told.
const telling = /^.*(?:告诉|[跟和对]你[说讲提聊])/;
const onlyTime = /(?:[时候会天年月周期节庆前后初底末阵儿子午]|五一|十一)的?\s*$/;
function earlierTime(input: string) {
  const parts = input.split(/[，,]/).map(part => part.replace(telling, ''));
  const asked = parts.some(part => /哪|什么/.test(part));
  return parts.some(
    part => sometime.test(part) && !moveMade(part) && (!asked || /住|哪|搬/.test(part) || onlyTime.test(part))
  );
}

function cityHistory(input: string, cities: VisibleFact[], at: Date, timezone?: string | null) {
  const dated = datedHistory(input, 'city', cities, at, timezone);
  if (dated) return dated;
  const first = /最早|最初|一开始/.test(input);
  const previous = /以前|之前|原来|过去|曾经|上一次|上次|搬家前/.test(input);
  // Where they live now is no answer to where they lived last year.
  if (!first && !previous) {
    if (/小时候|童年/.test(input)) return '我没有可以确认的你小时候的居住地记录。';
    return earlierTime(input) ? '我还不能确定你指的是哪一天。告诉我几月几号，我再查那天的记录。' : undefined;
  }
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

// The message with what it leaves out about the favorite color that is on record (MOMO-US-119). “说错了，是蓝色” is about that
// one only when it came up right before. Otherwise the message stays what it is. Whoever talks to a device in a room may be
// somebody else.
type KnownColor = { value: string; source_no: number };
export const colorOf = (facts: Awaited<ReturnType<typeof memoryList>>): KnownColor | undefined => {
  const fact = facts.find(f => f.fact_key === 'color' && f.active);
  return fact?.value ? { value: fact.value, source_no: fact.source_no } : undefined;
};
export async function namingColor(tx: Transaction, t: Source, color: KnownColor | undefined, at: Date) {
  if (!color || (t.remember ?? 'auto') !== 'auto') return t.input;
  return bareColor(t.input, color.value)
    ? withColor(t.input, color, await rightBefore(tx, t), at)
    : withSubject(t.input, color.value);
}
type Before = { input: string; reply: string; source_no: number };
function withColor(input: string, color: KnownColor, before: Before | undefined, at: Date) {
  const named = bareColor(input, color.value);
  if (!named) return withSubject(input, color.value);
  return before && spokeOfColor(input, { ...before, gave: before.source_no === color.source_no }, color.value, at)
    ? named
    : input;
}
// The message before this one and its answer. None when something else came in between: a message that was cancelled, removed
// or heard by a device, a crisis, or words of Momo's own that this message answers.
async function rightBefore(tx: Transaction, t: Source) {
  const [last] = (
    await tx.execute<Before & { plain: boolean }>(
      sql`select input,reply,source_no,reply is not null and state='committed' and kind='normal' and remember='auto' and removed_at is null
          and memory_version=${t.memory_version} and data_version=${t.data_version}
          and not exists(select 1 from turns where id=${t.id} and greeting_id is not null) as plain
        from turns where user_id=${t.user_id} and conversation_id=${t.conversation_id} and source_no<${t.source_no} order by source_no desc limit 1`
    )
  ).rows;
  return last?.plain ? last : undefined;
}

export async function buildContext(
  tx: Transaction,
  t: Source,
  enabled: boolean,
  at: Date,
  timezone?: string | null,
  // `stated`: what the user asked to have remembered, without the asking (MOMO-US-115).
  options?: { language: 'zh-CN' | 'en'; question: string; stated?: string }
) {
  const en = options?.language === 'en';
  // Both are only read here. What is kept and said back comes from `said` and from what is on record.
  const typed = simplified(t.input);
  const subject = options ? simplified(options.question) : typed;
  let userName: string | null | undefined;
  const context: string[] = [];
  const sources = new Set<number>();
  const facts = enabled ? await memoryList(tx, at) : [];
  const recent = enabled
    ? []
    : (
        await tx.execute<Spoken>(
          sql`select input,reply,source_no,${spokenLike} from turns where conversation_id=${t.conversation_id} and state='committed' and kind='normal' and removed_at is null and memory_version=${t.memory_version} and data_version=${t.data_version}
            and external_target is not distinct from ${t.external_target ?? null} and source_no<${t.source_no} order by source_no desc limit 8`
        )
      ).rows;
  // With memory off, replay only this conversation's authorized short-term window.
  const { now: temporary, hobbies: temporaryHobbies, searching, shade } = statements(recent.reverse(), at);
  const color = enabled ? colorOf(facts) : shade;
  const knownColor = color?.value;
  const knownHobbies = enabled
    ? new Set(facts.filter(f => f.fact_key === 'preference' && f.active).map(f => f.value!))
    : temporaryHobbies;
  const knownCity = enabled ? facts.find(f => f.fact_key === 'city' && f.active)?.value : temporary.get('city');
  const knownSearches = enabled
    ? new Set(searches.filter(key => facts.some(f => f.fact_key === key && f.active)))
    : searching();
  const savedName = facts.find(f => f.fact_key === 'name' && f.active)?.value;
  const knownName = enabled ? savedName : temporary.get('name');
  const input = options?.stated ?? (await namingColor(tx, t, color, at));
  const wrong = options?.stated ? undefined : putsRight(input, [savedName, knownColor, ...knownHobbies]);
  const wasWrong = (value: string | null | undefined) => !!value && !!wrong && denies(wrong, value);
  const said = wrong?.text ?? input;
  // Dates are read against the original message, never the time the task runs.
  const received = new Date(t.message_at ?? t.received_at ?? at);
  const [found] = enabled ? corrections(t.input, received, timezone) : [];
  const move = found?.kind === 'value' && !(await knowsCity(tx, t, found.wrong)) ? undefined : found;
  // “说错了，我住在湖州不是杭州” puts the record right. A second one beside it would make it a move.
  const read = proposals(said, at, knownColor, knownHobbies, knownCity, knownSearches, knownName).filter(
    ({ key }) => key !== 'color' || !colorInText(said, knownColor)
  );
  const proposed = read.filter(({ key }) => key !== 'city' || !move);
  const misstated: Misstated[] =
    !enabled || !wrong || wrong.moved
      ? []
      : [
          ...proposed.flatMap(({ key, value }): Misstated[] => {
            const before = key === 'color' ? knownColor : key === 'name' ? savedName : undefined;
            return value && before && before !== value && (!wrong.denied.length || wasWrong(before))
              ? [{ key, value: before }]
              : [];
          }),
          ...(proposed.some(({ key, value }) => key === 'preference' && value)
            ? [...knownHobbies]
                .filter(value => wasWrong(value))
                .map((value): Misstated => ({ key: 'preference', value }))
            : [])
        ];
  const corrected: CityCorrection[] = [];
  if (move?.kind === 'ordinal') {
    // The first known home is the baseline. Count changes, not repeated mentions of the same city.
    const cities = facts.filter(f => f.fact_key === 'city' && f.source_no < t.source_no).reverse();
    const changes = cities.filter((f, i) => i > 0 && f.value !== cities[i - 1]!.value);
    const target = changes[move.move - 1];
    if (target && cities.every(f => f.value && !f.overdue)) {
      corrected.push({ kind: 'source', source: target.source_no, date: move.date });
    } else context.push('没有足够的搬家记录来确定这一次，请确认具体城市。');
  } else if (move?.kind === 'dated' && move.declaration && timezone) {
    // A newly reported move can extend the timeline, never insert itself between existing intervals.
    const cities = facts.filter(f => f.fact_key === 'city');
    const latest = cities[0];
    const start = zonedMidnight(move.date, timezone);
    // “我搬到国外了” ended the last one and left the place open.
    const open = latest?.active || (latest?.value === null && !latest.overdue);
    if (
      latest?.value !== move.value &&
      (!latest || (open && latest.source_no < t.source_no && Date.parse(latest.valid_from) < start.getTime()))
    ) {
      proposed.push({ key: 'city', value: move.value, ends: null, validFrom: start });
    } else if (cities.some(f => f.value === move.value)) corrected.push(move);
    else context.push('搬家日期与已知记录冲突，请确认日期和城市。');
  } else if (move) corrected.push(move);
  const keys = new Set<FactKey>(proposed.map(p => p.key));
  if (move) keys.add('city');
  // A previous answer can repeat a superseded value even if retrieval itself is correct. `outdated` below says which ones
  // do: the topic alone does not take the talk out of the history.
  const excludeFromHistory = new Set<FactKey>(keys);
  const revisions = enabled
    ? (
        await tx.execute<{ key: FactKey; retracted: string | null; source_no: number }>(
          sql`select distinct f.key,f.retracted,c.source_no from memory_items f
            join turns c on c.id=f.corrected_by and c.user_id=f.user_id
            where f.user_id=${t.user_id} and f.kind='fact'`
        )
      ).rows
    : [];
  const retracted = revisions.flatMap(row => (row.key === 'city' && row.retracted ? bothNames(row.retracted) : []));
  // Said again after the correction, such a word means something else: “我买了条紫色的裙子”.
  const wrongUntil = [
    ...revisions.flatMap(row =>
      row.key !== 'city' && row.retracted ? [{ value: row.retracted, source: row.source_no }] : []
    ),
    ...misstated.map(({ value }) => ({ value, source: t.source_no }))
  ];
  const lastCityCorrection = revisions.reduce(
    (latest, row) => (row.key === 'city' ? Math.max(latest, row.source_no) : latest),
    0
  );
  // Also when this message says nothing of it: an earlier one still has the former name.
  for (const fact of facts) if (!fact.active || fact.uncertain) excludeFromHistory.add(fact.fact_key);
  if (!enabled) for (const key of factKeys) excludeFromHistory.add(key);
  // Even an indirect follow-up can otherwise bring a superseded address back via a prior reply.
  const currentCity = facts.find(f => f.fact_key === 'city' && f.active);
  if (enabled && !currentCity) excludeFromHistory.add('city');
  for (const fact of facts)
    if (fact.fact_key === 'city' && fact.value && fact.value !== currentCity?.value)
      retracted.push(...bothNames(fact.value));
  // A historical question about one fact does not change the timeframe of the next question.
  const questions = subject.split(/[。！？!?.；;\n]/);
  const topics = preferenceQuestions(subject);
  const requested = topics.comparison || factRequest.test(subject);
  // “我最近在忙什么” is answered from what the user is in the middle of. It names no search of its own.
  const recentLife = asksRecentLife(subject);
  let comparisonColor: string | null | undefined = topics.comparison ? null : undefined;
  // What the question is about. Its answer is written here, so no earlier word about it is to change that one.
  const inQuestion = new Set<FactKey>();
  if (topics.direct || (requested && (topics.preference || topics.taste) && !topics.broad && !topics.color)) {
    // Previous pairs can leak a color into a hobby suggestion or a hobby into a food request.
    excludeFromHistory.add('color');
    excludeFromHistory.add('preference');
    inQuestion.add('color').add('preference');
  }
  for (const key of factKeys) {
    // A correction is applied on commit. Do not answer it as a query against the old timeline.
    if (key === 'city' && move && !proposed.some(p => p.key === 'city')) continue;
    const question =
      key === 'color'
        ? (topics.color ?? (keys.has(key) ? typed : en ? undefined : topics.broad))
        : key === 'preference'
          ? topics.preference
          : // “我妈叫什么？我叫什么？” asks both. The one about the user comes first.
            ((key === 'name' || key === 'city') &&
              questions.find(part => cues[key].test(part) && whose(key, part) === 'mine')) ||
            questions.find(part => cues[key].test(part));
    if (!question && recentLife && (key === 'housing' || key === 'job')) {
      const fact = facts.find(f => f.fact_key === key && f.active);
      // Only a search that is still on. The user did not ask about the ones that ended or were never mentioned.
      const value = enabled ? fact?.value : temporary.get(key);
      if (!value) continue;
      keys.add(key);
      if (fact) sources.add(fact.source_no);
      context.push(
        en ? `You said you are looking for a ${key === 'housing' ? 'home' : 'job'}.` : `你提过自己${value}。`
      );
      continue;
    }
    if (!question) continue;
    // A dated move without a time zone still needs clarification, even as a statement.
    const missingZone =
      enabled &&
      !timezone &&
      key === 'city' &&
      /搬到|搬去|搬来|搬家/.test(question) &&
      cityDate(question, localDate(received, 'UTC'));
    // “我妈叫什么名字” and “我钥匙在哪” are not about the user's own name or home, so neither what is known of it nor that
    // nothing is known belongs in the answer. When it cannot be told, only what is known goes along.
    const about = key === 'name' || key === 'city' ? whose(key, question) : 'mine';
    const mine = about === 'mine' || missingZone || keys.has(key);
    if (!keys.has(key) && !missingZone && (!requested || about === 'theirs')) {
      excludeFromHistory.add(key);
      continue;
    }
    // “之前告诉过你我叫什么” asks for the current name, “我之前叫什么” asks for the old one.
    const history =
      key === 'name'
        ? /(?:以前|之前|原来|过去|曾经)(?:的|是)?(?:叫|名字|姓名|称呼|昵称)/.test(question)
        : // “我以前喜欢紫色，现在喜欢蓝色” asks nothing, and the color it gives is the one now.
          !(key === 'color' && !topics.color && keys.has(key)) &&
          /以前|之前|原来|过去|曾经|\b(?:was my|did i|previous|used to)\b/i.test(question);
    if (
      key === 'name' &&
      !keys.has(key) &&
      /^(?:请问)?(?:你叫什么|你的?(?:姓名|名字|昵称)|(?:我该)?怎么称呼你)/.test(typed.trim()) &&
      !/我叫|我的|我呢/.test(typed)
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
      for (const { value } of misstated) now.delete(value);
      const past = [
        ...new Set(candidates.filter(f => !f.active && f.value && !f.overdue && !now.has(f.value)).map(f => f.value!))
      ].reverse();
      const values = history ? past : [...now];
      value = values.length ? list(values, en) : null;
      uncertain = !mine.length && !values.length && candidates.some(f => f.active && f.uncertain);
      overdue = !values.length && !uncertain && candidates.some(f => f.latest && f.overdue);
    }
    // “国庆住哪” may be about a trip. Where they live now is no answer to that either.
    const another = () => key === 'city' && (earlierTime(question) || !!askedDay(question, localDate(received, 'UTC')));
    if (!mine && (!value || another())) {
      excludeFromHistory.add(key);
      continue;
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
    if (enabled && key === 'city' && !current && mine) {
      // “5月20号那天我家还在老房子吧？我那会儿住哪” gives the day in the sentence before.
      const day =
        /那[时会天阵]|当时/.test(question) && !cityDate(question, localDate(received, 'UTC')) ? subject : question;
      const answer = cityHistory(day, candidates, received, timezone);
      if (answer || candidates.length > 1) excludeFromHistory.add(key);
      if (answer) {
        inQuestion.add(key);
        say(answer);
        continue;
      }
    }
    if ((key === 'housing' || key === 'job') && activityQuestion(question) === key) {
      // Expiration stops current use. An explicit past date can still fall within the confirmed interval.
      excludeFromHistory.add(key);
      inQuestion.add(key);
      const dated = datedHistory(question, key, candidates, received, timezone);
      say(dated ?? (value ? `你提过自己${value}。` : `我没有可以确认的${descriptions[key]}记录。`));
      continue;
    }
    if (key === 'name' && !history) userName = value ?? null;
    if (key === 'color' && topics.comparison && !uncertain) comparisonColor = value ?? null;
    if (uncertain && !current && !history) say(en ? 'Is that still your preference?' : '这个偏好现在还适用吗？');
    else if (en) {
      if (!value) say(`I don’t know your ${history ? 'previous ' : ''}${englishLabels[key]} yet.`);
      else if (key === 'preference' || key === 'color')
        say(
          `You mentioned that you ${history ? 'used to like' : 'like'} ${key === 'color' ? englishPreference(value) : value}.`
        );
      else
        say(
          `You said your ${englishLabels[key]} ${history ? 'was' : 'is'} ${key === 'city' ? cityInEnglish(value) : value}.`
        );
    } else if (key === 'color' && value) say(`你${history ? '以前' : ''}提过自己喜欢${value}。`);
    else if (key === 'color' && !current && topics.direct) say(`我还不确定你${history ? '以前' : ''}喜欢什么颜色。`);
    else if (value && key === 'preference' && !history) say(`你提过自己喜欢${value}。`);
    else if (value)
      say(
        `${history ? '你以前提到过' : '你提到的'}${key === 'city' && history ? '居住地' : descriptions[key]}是${value}。`
      );
    else if (/[?？]|哪|什么|记得|\b(?:what|do you remember)\b/i.test(typed))
      say(`我没有可以确认的${descriptions[key]}记录。`);
  }
  const outdated = new Map<FactKey, Outdated>();
  for (const key of excludeFromHistory) {
    const stated = proposed.filter(p => p.key === key);
    const kept = facts.filter(f => f.fact_key === key);
    // One value takes the place of another, except for interests. A corrected home takes it when this is committed.
    const replaced = key !== 'preference' && (stated.length > 0 || (key === 'city' && !!move));
    const now = [
      ...(replaced ? [] : kept.filter(f => f.active && !f.uncertain).map(f => f.value!)),
      ...stated.flatMap(p => p.value ?? [])
    ].filter(
      value => ![...stated.filter(p => !p.value).map(p => p.item), ...misstated.map(w => w.value)].includes(value)
    );
    const told = kept.map(({ item, value, source_no }) => ({ key, item, value, source_no }));
    outdated.set(key, {
      ...(enabled ? { saved: { now, told } } : {}),
      any: inQuestion.has(key),
      all: kept.some(f => f.latest && f.overdue)
    });
  }
  return {
    said,
    context,
    userName,
    colorOnly: topics.direct,
    comparisonColor,
    outdated,
    keys: [...keys],
    // A second name or city that the message does not say has changed waits with what was said in passing.
    proposals: enabled ? proposed.filter(fact => !inDoubt(fact, t.input, { name: savedName, city: knownCity })) : [],
    likely: enabled ? likelyFacts(t.input, at, { name: savedName, city: knownCity, color: knownColor }) : [],
    // For a device that may keep things without being told what is already known (MOMO-US-624). No correction is applied
    // for it, so where the user says they live waits for them like the rest.
    stated: [...read.filter(fact => !proposed.includes(fact)), ...proposed],
    corrections: corrected,
    misstated,
    retracted,
    wrongUntil,
    lastCityCorrection,
    timezone,
    sources: [...sources].sort((x, y) => x - y)
  };
}
