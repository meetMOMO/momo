import { sql } from 'drizzle-orm';
import {
  askedPlans,
  mayAskPlans,
  cleanTitle,
  dayAhead,
  eventProposals,
  excluded,
  habitProposal,
  habitRequest,
  localDate,
  mayRecallEvent,
  overlaps,
  recalledPerReply,
  reflectionRules,
  relativeDay,
  simplified,
  valid,
  type CandidateKind,
  type Days,
  type EventProposal,
  type HabitProposal,
  type Upcoming
} from '@meetmomo/momo-core';
import { traitUncertain } from '@meetmomo/momo-core';
import type {
  CorrectionProposal,
  MemoryProposal,
  PersonChange,
  PersonRecord,
  ToldProposal,
  TraitRecord
} from '@meetmomo/momo-contract';
import type { Transaction } from './index.js';
import { confirmCorrection } from './amend.js';
import { keepTold } from './memory.js';
import type { Job } from './outbox.js';
import { iso } from './time.js';
import { allDates, applyPersonChange, leaveHistory, recordExtraction } from './understanding.js';

// Runs for one committed, ordinary source under the same lease and consent checks as other memory jobs.
export async function reflect(tx: Transaction, job: Job, at: Date, raw?: unknown) {
  const [row] = (
    await tx.execute<{
      input: string;
      kind: string;
      source_no: number;
      message_at: string | null;
      timezone: string | null;
      reflection: boolean;
      events: boolean;
      people: boolean;
      traits: boolean;
    }>(sql`select t.input,t.kind,t.source_no,t.message_at,t.received_timezone as timezone,a.reflection,a.events,a.people,a.traits from turns t join accounts a on a.user_id=t.user_id
      where t.id=${job.reference} and t.state='committed' and t.removed_at is null`)
  ).rows;
  if (!row?.input || row.kind !== 'normal') return;
  if (row.people || row.traits) await recordExtraction(tx, job, row, raw, at);
  const rows: { kind: CandidateKind; slot: string; proposal: EventProposal | HabitProposal }[] = [];
  if (row.reflection && habitRequest(row.input))
    rows.push({ kind: 'habit', slot: habitProposal.category, proposal: habitProposal });
  if (row.events && row.timezone && row.message_at) {
    const received = new Date(row.message_at);
    const upcoming = await upcomingEvents(tx, received, row.timezone);
    for (const { slot, proposal } of eventProposals(row.input, received, row.timezone, upcoming))
      rows.push({ kind: 'event', slot, proposal });
  }
  for (const c of rows)
    await tx.execute(sql`insert into memory_items(user_id,turn_id,source_no,kind,key,proposal,state,rules,consent_version,data_version,created_at)
      values (${job.user_id},${job.reference},${row.source_no},${c.kind},${c.slot},${JSON.stringify(c.proposal)}::jsonb,'proposed',${reflectionRules},${job.consent_version},${job.data_version},${at})
      on conflict do nothing`);
}

async function upcomingEvents(tx: Transaction, at: Date, zone: string) {
  const today = localDate(at, zone);
  return (
    await tx.execute<Upcoming>(sql`select id,proposal->>'title' as title,proposal->>'date' as date from memory_items
      where kind='event' and state='confirmed' and proposal->>'date'>=${today} order by proposal->>'date',source_no,id`)
  ).rows;
}

type Proposal =
  EventProposal | HabitProposal | PersonRecord | PersonChange | TraitRecord | ToldProposal | CorrectionProposal;
export type Candidate = {
  id: string;
  kind: CandidateKind;
  state: string;
  proposal: Proposal | null;
  revision: number;
  source_no: number;
  conversation_id: string;
  created_at: string;
  decided_at: string | null;
  expired: boolean;
  sources: number[];
  subject_id: string | null;
  last: string | null;
};
type Account = {
  user_id: string;
  memory: boolean;
  memory_version: number;
  data_version: number;
  timezone: string | null;
};
// Proposals of the current consent and data versions, plus decided rows the user may still act on or review.
// A decided row stays listed after an unrelated deletion: its own deletion removes it. Evidence still being
// collected for a trait, and changes already applied to a person, are never listed. Neither is a correction of something
// that has changed since: it can only fail.
export async function candidateList(tx: Transaction, a: Account, at: Date): Promise<MemoryProposal[]> {
  if (!a.memory) return [];
  const today = a.timezone ? localDate(at, a.timezone) : null;
  const rows = (
    await tx.execute<
      Omit<Candidate, 'expired'> & { device: string | null }
    >(sql`select m.id,m.kind,m.state,m.proposal,m.revision,m.source_no,t.conversation_id,m.created_at,m.decided_at,m.subject_id,c.client_name as device,
      coalesce((select array_agg(s.source_no order by s.source_no) from memory_sources s where s.item_id=m.id),array[m.source_no])
        || array(select f.source_no from memory_items f where f.subject_id=m.id and f.kind='correction' and f.state='confirmed' order by f.source_no) as sources,
      (select max(st.received_at) from memory_sources s join turns st on st.id=s.turn_id where s.item_id=m.id) as last
      from memory_items m join turns t on t.id=m.turn_id join conversations c on c.id=t.conversation_id and c.revoked_at is null
      where m.kind not in ('fact','note') and (
        (m.state=case when m.kind in ('told','correction') then 'collecting' else 'proposed' end and m.data_version=${a.data_version} and m.consent_version=${a.memory_version} and t.state='committed' and t.removed_at is null
          and (m.kind<>'correction' or exists(select 1 from memory_items i where i.id=m.subject_id and i.state in ('confirmed','kept') and i.revision=(m.proposal->>'revision')::int)))
        or (m.state in ('confirmed','ended','superseded','withdrawn','held') and m.subject_id is null))
      order by m.source_no desc,m.created_at desc`)
  ).rows;
  // Each row's kind and proposal were written together by reflect(), the extraction or decide(), so the pairing holds.
  const candidates = rows.map(({ last, device, ...row }) => {
    const r = { ...row, created_at: iso(row.created_at), decided_at: iso(row.decided_at) };
    // The page shows what would be kept, not how it is stored.
    if (r.kind === 'told')
      return {
        id: r.id,
        kind: r.kind,
        state: 'proposed',
        proposal: { facts: (r.proposal as ToldProposal).facts.map(({ key, value }) => ({ key, value })) },
        revision: r.revision,
        source_no: r.source_no,
        conversation_id: r.conversation_id,
        created_at: r.created_at,
        decided_at: r.decided_at,
        expired: false,
        device
      } satisfies MemoryProposal;
    if (r.kind === 'correction') {
      const { of, item, label, field, before, after } = r.proposal as CorrectionProposal;
      return {
        id: r.id,
        kind: r.kind,
        state: 'proposed',
        proposal: { of, item, label, field, before, after },
        revision: r.revision,
        source_no: r.source_no,
        conversation_id: r.conversation_id,
        created_at: r.created_at,
        decided_at: null,
        expired: false
      } satisfies MemoryProposal;
    }
    // One that was never confirmed is over as well. It is still there to be refused, but nobody is asked about it.
    const open = r.state === 'confirmed' || r.state === 'proposed';
    const item = {
      ...r,
      expired: r.kind === 'event' && open && !!today && (r.proposal as EventProposal).date < today
    };
    // People and traits carry several sources and a subject. A plan has more than one once it was corrected.
    if (r.kind !== 'person' && r.kind !== 'trait')
      return Object.fromEntries(
        Object.entries(item).filter(
          ([field]) => (field !== 'sources' || item.sources.length > 1) && field !== 'subject_id'
        )
      ) as MemoryProposal;
    return {
      ...item,
      ...(r.kind === 'trait'
        ? { uncertain: r.state === 'confirmed' && !!last && traitUncertain(new Date(last), at) }
        : {})
    } as MemoryProposal;
  });
  const manual = (
    await tx.execute<{
      id: string;
      name: string;
      relation: PersonRecord['relation'];
      aliases: string[];
      profile: PersonRecord['profile'] | null;
      state: string;
      revision: number;
      created_at: string;
    }>(sql`select id,name,relation,aliases,profile,state,revision,created_at from manual_people
      where state in ('confirmed','ended') order by created_at,id`)
  ).rows;
  return [
    ...candidates,
    ...manual.map(row => ({
      id: row.id,
      kind: 'person' as const,
      state: row.state,
      proposal: {
        name: row.name,
        relation: row.relation,
        aliases: row.aliases,
        ...(row.profile ? { profile: row.profile } : {})
      },
      revision: row.revision,
      source_no: 0,
      conversation_id: '',
      created_at: iso(row.created_at),
      decided_at: iso(row.created_at),
      expired: false,
      sources: [],
      subject_id: null
    }))
  ];
}

export type Decision = 'confirm' | 'reject' | 'edit' | 'end' | 'withdraw';
export type Edit = { title?: string; date?: string };
type Switches = { reflection: boolean; events: boolean; people: boolean; traits: boolean };
const switchFor = { event: 'events', habit: 'reflection', person: 'people', trait: 'traits' } as const;
// Every decision names the revision the user saw. A stale view, revoked consent or deleted source changes nothing.
export async function decide(
  tx: Transaction,
  a: Account & Switches,
  id: string,
  action: Decision,
  revision: number,
  at: Date,
  edit: Edit = {}
) {
  if (!a.memory) return;
  // Manually added relationship-graph nodes have no source turn. They still
  // support the same end/withdraw controls as extracted people.
  if (action === 'end' || action === 'withdraw') {
    const [manual] = (
      await tx.execute<{
        id: string;
        name: string;
        relation: PersonRecord['relation'];
        aliases: string[];
        profile: PersonRecord['profile'] | null;
        state: string;
        revision: number;
      }>(sql`select id,name,relation,aliases,profile,state,revision from manual_people where id=${id} for update`)
    ).rows;
    if (manual) {
      if (manual.revision !== revision || manual.state !== 'confirmed') return;
      const proposal: PersonRecord = {
        name: manual.name,
        relation: manual.relation,
        aliases: manual.aliases,
        ...(manual.profile ? { profile: manual.profile } : {})
      };
      await tx.execute(
        sql`update manual_people set state='ended',revision=revision+1,updated_at=clock_timestamp() where id=${id}`
      );
      return { id, state: 'ended', proposal, revision: revision + 1 };
    }
  }
  const [c] = (
    await tx.execute<{
      id: string;
      kind: CandidateKind | 'note';
      state: string;
      proposal: Proposal | null;
      revision: number;
      consent_version: number;
      data_version: number;
      turn_id: string;
      source_no: number;
      subject_id: string | null;
      source: boolean;
    }>(sql`select m.id,m.kind,m.state,m.proposal,m.revision,m.consent_version,m.data_version,m.turn_id,m.source_no,m.subject_id,
      exists(select 1 from turns t join conversations c on c.id=t.conversation_id where t.id=m.turn_id and t.state='committed' and t.removed_at is null and c.revoked_at is null) as source
      from memory_items m where m.id=${id} and m.kind<>'fact' for update`)
  ).rows;
  if (!c || c.revision !== revision) return;
  // What was told to a device has its own switch there. Long-term memory being on is enough here.
  if (c.state === 'held') return decideHeld(tx, a.user_id, c, action);
  if (c.kind === 'note') return;
  const waits = c.kind === 'told' || c.kind === 'correction';
  const enabled = c.kind === 'told' || c.kind === 'correction' || a[switchFor[c.kind]];
  if (action === 'confirm' || action === 'reject' || action === 'edit') {
    if (
      c.state !== (waits ? 'collecting' : 'proposed') ||
      c.consent_version !== a.memory_version ||
      c.data_version !== a.data_version ||
      !c.source
    )
      return;
    if (action !== 'reject' && !enabled) return;
    if (c.kind === 'correction' && action === 'edit') return;
  } else if (
    c.state !== 'confirmed' ||
    c.kind === 'correction' ||
    (c.kind === 'person' && c.subject_id) ||
    (action === 'end' && c.kind !== 'event' && c.kind !== 'person')
  )
    return;
  let proposal = c.proposal;
  if (action === 'edit') {
    if (c.kind !== 'event' || !a.timezone) return;
    const current = proposal as EventProposal;
    const title = edit.title === undefined ? current.title : cleanTitle(edit.title);
    const date = edit.date ?? current.date;
    if (
      title.length < 2 ||
      title.length > 24 ||
      excluded.test(simplified(title)) ||
      !valid(date) ||
      date < localDate(at, a.timezone)
    )
      return;
    proposal = { ...current, title, date };
    await tx.execute(
      sql`update memory_items set proposal=${JSON.stringify(proposal)}::jsonb,revision=revision+1 where id=${id}`
    );
    return { id, state: 'proposed', proposal, revision: revision + 1 };
  }
  const state = { confirm: 'confirmed', reject: 'rejected', end: 'ended', withdraw: 'withdrawn' }[action];
  if (c.kind === 'told') {
    if (action === 'confirm') await keepTold(tx, { ...c, user_id: a.user_id }, proposal, at);
    // Either it lives on as facts or not at all. No job proposes it again.
    await tx.execute(sql`delete from memory_items where id=${id}`);
    return { id, state, proposal: null, revision: revision + 1 };
  }
  // The thing it is about changes. Refused, nothing is left of what it would have become.
  if (c.kind === 'correction') {
    if (action === 'reject') await tx.execute(sql`delete from memory_items where id=${id}`);
    else if (!(await confirmCorrection(tx, id, at))) return;
    return { id, state, proposal: null, revision: revision + 1 };
  }
  if (action === 'confirm') {
    // One habit per category. A confirmed change of date replaces the event it names.
    if (c.kind === 'habit')
      await tx.execute(
        sql`update memory_items set state='superseded',valid_until=${at},decided_at=${at} where kind='habit' and state='confirmed' and id<>${id}`
      );
    const replaces = c.kind === 'event' ? (proposal as EventProposal).replaces : undefined;
    // The same new date can be proposed twice. Confirming both still leaves one.
    if (replaces)
      await tx.execute(
        sql`update memory_items set state='superseded',valid_until=${at},decided_at=${at} where id<>${id} and (id=${replaces} or proposal->>'replaces'=${replaces}) and kind='event' and state='confirmed'`
      );
    // A change to a person applies to that person; the person and each trait keep their own sources.
    if (c.kind === 'person' && c.subject_id) {
      if (!(await applyPersonChange(tx, a.user_id, c, at))) return;
    } else if (c.kind === 'person')
      await tx.execute(sql`insert into memory_sources(user_id,item_id,turn_id,source_no) values (${a.user_id},${id},${c.turn_id},${c.source_no})
        on conflict do nothing`);
  }
  // A rejection keeps no proposed content. Its row only blocks a replayed job from proposing it again.
  await tx.execute(sql`update memory_items set state=${state},decided_at=${at},revision=revision+1,
    proposal=case when ${state}='rejected' then null else proposal end,
    valid_until=case when ${state} in ('ended','withdrawn') then ${at}::timestamptz else valid_until end where id=${id}`);
  return { id, state, proposal: state === 'rejected' ? null : proposal, revision: revision + 1 };
}

// Out of use since a correction whose new words are never kept (MOMO-US-119). The user goes on using the old ones, or
// they go: here, with the dates a plan had before, in a restored backup, which a trigger sees to, and in what the model is
// given.
async function decideHeld(
  tx: Transaction,
  user: string,
  c: { id: string; kind: string; revision: number },
  action: Decision
) {
  if (action !== 'confirm' && action !== 'reject') return;
  const state = c.kind === 'note' ? 'kept' : 'confirmed';
  if (action === 'confirm')
    await tx.execute(sql`update memory_items set state=${state},revision=revision+1 where id=${c.id}`);
  else {
    const all = await allDates(tx, user, c.id);
    const ids = sql`${`{${all.join(',')}}`}::uuid[]`;
    // The register names only what goes while on hold. A backup may have an earlier date still in use, and not this one.
    await tx.execute(sql`update memory_items set state='held' where id=any(${ids}) and state<>'held'`);
    for (const id of all) await leaveHistory(tx, user, id);
    await tx.execute(sql`delete from memory_items where id=any(${ids})`);
  }
  return {
    id: c.id,
    state: action === 'confirm' ? 'confirmed' : 'rejected',
    proposal: null,
    revision: c.revision + 1
  };
}

// Only confirmed habits apply, and only while long-term memory is on.
export async function confirmedHabit(tx: Transaction, a: { memory: boolean }) {
  if (!a.memory) return false;
  return !!(await tx.execute(sql`select 1 from memory_items where kind='habit' and state='confirmed' limit 1`))
    .rowCount;
}

// Strong signals of an update about a plan. Ordinary sentences never pull a private plan into context.
const progressCue = /终于|定了|搞定|筹备|进展|那件事|场地|彩排|布置|怎么样了|\b(?:finally|progress|venue)\b/i;
const historyCue = /以前|之前|上次|过去|曾经|办过|去过|结束了|\b(?:before|last time|used to|previous)\b/i;
const pastPlanCue = /安排|计划|行程|活动|那件事|\b(?:plans?|events?|schedule|appointments?)\b/i;
type Plan = { id: string; title: string; date: string; state: string; source_no: number };
type Dated = Pick<Plan, 'title' | 'date'> & { state?: string };
// With how far away the day is, because the model counts badly. A plan that was ended before its day is not coming.
export function planLabel({ title, date, state }: Dated, today: string, language: 'zh-CN' | 'en') {
  const near = state === 'ended' && date > today ? undefined : relativeDay(date, today, language);
  if (language === 'en') return `${title} on ${date}${near ? ` (${near})` : ''}`;
  return `${date}${near ? `（${near}）` : ' '}${title}`;
}
// The one plan that may be meant.
export function maybePlan(plan: Dated, language: 'zh-CN' | 'en', today: string) {
  return language === 'en'
    ? `The user may be talking about a plan they confirmed: ${planLabel(plan, today, language)}. Only the plan and date are known; do not invent a company, a place or how it went. If it does not fit, do not mention it.`
    : `用户说的可能是确认过的这件安排：${planLabel(plan, today, language)}。只知道安排和日期，不要编造公司、地点和经过。对不上时不要提。`;
}
// Plans that may be the one meant, with an instruction to ask which. What did not fit is counted, not named.
export function severalPlans(plans: readonly Dated[], language: 'zh-CN' | 'en', today: string, more = 0) {
  if (language === 'en')
    return `The user has several confirmed plans: ${plans.map(p => `${planLabel(p, today, language)}`).join('; ')}.${more ? ` ${more} more, further from today, are not listed.` : ''} If it is unclear which one they mean, ask first.`;
  return `用户确认过多件安排：${plans.map(p => `${planLabel(p, today, language)}`).join('；')}。${more ? `另有 ${more} 件离今天更远的没有列出。` : ''}不确定指哪件时先问清楚，不要猜。`;
}
// “我明天有什么安排” is answered from what was confirmed for those days. With none, the model is told that there is none.
// `sure`: the whole sentence asks for it. Otherwise it only sounds like it, and the model decides.
function agendaLine(
  plans: readonly Plan[],
  { from, to }: Days,
  language: 'zh-CN' | 'en',
  today: string,
  more: number,
  sure: boolean
) {
  const list = plans.map(p => planLabel(p, today, language));
  if (language === 'en') {
    const when =
      from === to ? `${from} (${relativeDay(from, today, language)})` : to ? `${from} to ${to}` : 'today or later';
    const asks = sure
      ? 'The user is asking about their own plans.'
      : 'The user may be asking about their own plans. If they are not, mention none of this.';
    return plans.length
      ? `${asks} Confirmed for ${when}: ${list.join('; ')}.${more ? ` ${more} later ones are not listed.` : ''} Answer from these. Only the plan and date are known; do not invent a time, a place or other plans.`
      : `${asks} None is confirmed for ${when}. Say plainly that you have none on record and that there may be some they never confirmed; do not invent any.`;
  }
  const when = from === to ? `${from}（${relativeDay(from, today, language)}）` : to ? `${from} 到 ${to} ` : '今天以后';
  const asks = sure ? '用户在问自己的安排。' : '用户可能在问自己的安排，不是在问时，下面这些都不要提。';
  return plans.length
    ? `${asks}${when}确认过的有：${list.join('；')}。${more ? `另有 ${more} 件更晚的没有列出。` : ''}照这些回答，只知道安排和日期，不要编造钟点、地点和别的安排。`
    : `${asks}${when}没有确认过的安排。照实说没有记到，也说明可能有还没确认的，不要编造。`;
}
// Upcoming confirmed events for a progress update; ended ones only for a question about the past.
// One relevant event is named. Several are listed, the ones nearest to today, at most as many as one reply may carry.
export async function eventContext(
  tx: Transaction,
  // `room`: a device that anybody may be listening to. It reads out no list of plans, and brings none up by its day.
  a: { memory: boolean; events: boolean; timezone: string | null; room?: boolean },
  input: string,
  at: Date,
  language: 'zh-CN' | 'en'
) {
  const none = { lines: [] as string[], used: [] as string[], sources: [] as number[], answer: undefined, days: false };
  if (!a.memory || !a.events || !a.timezone || !mayRecallEvent(input)) return none;
  const today = localDate(at, a.timezone);
  const rows = (
    await tx.execute<Plan>(sql`select m.id,m.proposal->>'title' as title,m.proposal->>'date' as date,m.state,m.source_no
      from memory_items m where m.kind='event' and m.state in ('confirmed','ended','superseded') and m.proposal is not null
      order by m.proposal->>'date',m.source_no,m.id`)
  ).rows;
  const coming = rows.filter(r => r.state === 'confirmed' && r.date >= today);
  const named = rows.filter(r => overlaps(r.title, input));
  const asked = a.room ? undefined : askedPlans(input, at, a.timezone);
  const days = a.room ? undefined : (asked ?? mayAskPlans(input, at, a.timezone));
  if (days) {
    const then = coming.filter(r => r.date >= days.from && (!days.to || r.date <= days.to));
    const shown = then.slice(0, recalledPerReply);
    // “我那个摄影展是不是定了周六” names a plan that is on another day.
    const other = coming.find(r => named.includes(r) && !then.includes(r));
    const used = other && shown.length < recalledPerReply ? [...shown, other] : shown;
    return {
      ...none,
      days: true,
      lines: [
        agendaLine(shown, days, language, today, then.length - shown.length, !!asked),
        ...used.slice(shown.length).map(r => maybePlan(r, language, today))
      ],
      used: used.map(r => r.id),
      sources: used.map(r => r.source_no)
    };
  }
  const text = simplified(input);
  const asksHistory = historyCue.test(text);
  // “以前” selects the time, not the topic. A question about a former city or color needs no past plans.
  if (!named.length && !(asksHistory ? pastPlanCue : progressCue).test(text)) {
    // “明天好紧张” does not say about what. The only plan of that day may be it, and two are not guessed between.
    const day = a.room ? undefined : dayAhead(input, at, a.timezone);
    const [plan, ...others] = coming.filter(r => r.date === day);
    if (!plan || others.length) return none;
    return { ...none, lines: [maybePlan(plan, language, today)], used: [plan.id], sources: [plan.source_no] };
  }
  // A rescheduled row was replaced by its new date. It is neither current nor a separate past event.
  const pool = asksHistory
    ? rows.filter(r => r.state === 'ended' || (r.state === 'confirmed' && r.date < today))
    : coming;
  const relevant = named.length ? pool.filter(r => named.includes(r)) : pool;
  if (!relevant.length) return none;
  const en = language === 'en';
  const label = (r: Dated) => planLabel(r, today, language);
  if (relevant.length === 1) {
    const [r] = relevant;
    const past = asksHistory || r!.date < today || r!.state !== 'confirmed';
    // A direct progress question has a known date, but no confirmed progress. Keep the
    // answer separate from instructions. Mixed requests and ambiguous names stay conversational.
    const subject = text.trim().match(/^(.{2,24}?)(?:的)?(?:准备得?|进展)(?:怎么样|如何)了?[？?。]*$/)?.[1];
    const direct = !past && subject && simplified(r!.title).includes(subject);
    return {
      ...none,
      answer: direct
        ? en
          ? `You planned ${r!.title} for ${r!.date}. I don’t know how preparations are going.`
          : `你确认的安排是 ${r!.date} ${r!.title}。具体准备得怎么样，我还不清楚。`
        : undefined,
      lines: [
        en
          ? `The user ${past ? 'had' : 'has'} a confirmed plan: ${label(r!)}. Only the plan and date are known; do not invent other details.`
          : `用户${past ? '之前确认过的安排' : '确认过的近期安排'}：${label(r!)}。只知道安排和日期，不要编造其他细节。`
      ],
      used: [r!.id],
      sources: [r!.source_no]
    };
  }
  // In order of date, so the nearest are the first of what is coming and the last of what is over.
  const nearest = asksHistory ? relevant.slice(-recalledPerReply) : relevant.slice(0, recalledPerReply);
  return {
    ...none,
    lines: [severalPlans(nearest, language, today, relevant.length - nearest.length)],
    used: nearest.map(r => r.id),
    sources: nearest.map(r => r.source_no)
  };
}
