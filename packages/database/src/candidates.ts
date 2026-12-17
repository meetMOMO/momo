import { sql } from 'drizzle-orm';
import {
  cleanTitle,
  eventProposals,
  excluded,
  habitProposal,
  habitRequest,
  localDate,
  overlaps,
  reflectionRules,
  valid,
  type CandidateKind,
  type EventProposal,
  type HabitProposal,
  type Upcoming
} from '@meetmomo/momo-core';
import type { MemoryProposal } from '@meetmomo/momo-contract';
import type { Transaction } from './index.js';
import type { Job } from './outbox.js';

// Runs for one committed, ordinary source under the same lease and consent checks as other memory jobs.
export async function reflect(tx: Transaction, job: Job, at: Date) {
  const [row] = (
    await tx.execute<{
      input: string | null;
      kind: string;
      source_no: number;
      timezone: string | null;
      reflection: boolean;
      events: boolean;
    }>(sql`select t.input,t.kind,t.source_no,a.timezone,a.reflection,a.events from turns t join accounts a on a.user_id=t.user_id
      where t.id=${job.reference} and t.state='committed' and t.removed_at is null`)
  ).rows;
  if (!row?.input || row.kind !== 'normal') return;
  const rows: { kind: CandidateKind; slot: string; proposal: EventProposal | HabitProposal }[] = [];
  if (row.reflection && habitRequest(row.input))
    rows.push({ kind: 'habit', slot: habitProposal.category, proposal: habitProposal });
  if (row.events && row.timezone) {
    const upcoming = await upcomingEvents(tx, at, row.timezone);
    for (const { slot, proposal } of eventProposals(row.input, at, row.timezone, upcoming))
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
      where kind='event' and state='confirmed' and proposal->>'date'>=${today} order by proposal->>'date',created_at`)
  ).rows;
}

export type Candidate = {
  id: string;
  kind: CandidateKind;
  state: string;
  proposal: EventProposal | HabitProposal | null;
  revision: number;
  source_no: number;
  conversation_id: string;
  created_at: string;
  decided_at: string | null;
  expired: boolean;
};
type Account = {
  user_id: string;
  memory: boolean;
  memory_version: number;
  data_version: number;
  timezone: string | null;
};
// Proposals of the current consent and data versions, plus decided rows the user may still act on or review.
export async function candidateList(tx: Transaction, a: Account, at: Date): Promise<MemoryProposal[]> {
  if (!a.memory) return [];
  const today = a.timezone ? localDate(at, a.timezone) : null;
  const rows = (
    await tx.execute<
      Omit<Candidate, 'expired'>
    >(sql`select m.id,m.kind,m.state,m.proposal,m.revision,m.source_no,t.conversation_id,m.created_at,m.decided_at
      from memory_items m join turns t on t.id=m.turn_id join conversations c on c.id=t.conversation_id and c.revoked_at is null
      where m.kind<>'fact' and m.data_version=${a.data_version} and (
        (m.state='proposed' and m.consent_version=${a.memory_version} and t.state='committed' and t.removed_at is null)
        or m.state in ('confirmed','ended','superseded','withdrawn'))
      order by m.source_no desc,m.created_at desc`)
  ).rows;
  // Each row's kind and proposal were written together by reflect() or decide(), so the pairing holds.
  return rows.map(
    r =>
      ({
        ...r,
        expired: r.kind === 'event' && r.state === 'confirmed' && !!today && (r.proposal as EventProposal).date < today
      }) as MemoryProposal
  );
}

export type Decision = 'confirm' | 'reject' | 'edit' | 'end' | 'withdraw';
export type Edit = { title?: string; date?: string };
// Every decision names the revision the user saw. A stale view, revoked consent or deleted source changes nothing.
export async function decide(
  tx: Transaction,
  a: Account & { reflection: boolean; events: boolean },
  id: string,
  action: Decision,
  revision: number,
  at: Date,
  edit: Edit = {}
) {
  if (!a.memory) return;
  const [c] = (
    await tx.execute<{
      kind: CandidateKind;
      state: string;
      proposal: EventProposal | HabitProposal | null;
      revision: number;
      consent_version: number;
      data_version: number;
      source: boolean;
    }>(sql`select m.kind,m.state,m.proposal,m.revision,m.consent_version,m.data_version,
      exists(select 1 from turns t join conversations c on c.id=t.conversation_id where t.id=m.turn_id and t.state='committed' and t.removed_at is null and c.revoked_at is null) as source
      from memory_items m where m.id=${id} and m.kind<>'fact' for update`)
  ).rows;
  if (!c || c.revision !== revision || c.data_version !== a.data_version) return;
  const enabled = c.kind === 'event' ? a.events : a.reflection;
  if (action === 'confirm' || action === 'reject' || action === 'edit') {
    if (c.state !== 'proposed' || c.consent_version !== a.memory_version || !c.source) return;
    if (action !== 'reject' && !enabled) return;
  } else if (c.state !== 'confirmed' || (action === 'end' && c.kind !== 'event')) return;
  let proposal = c.proposal;
  if (action === 'edit') {
    if (c.kind !== 'event' || !a.timezone) return;
    const current = proposal as EventProposal;
    const title = edit.title === undefined ? current.title : cleanTitle(edit.title);
    const date = edit.date ?? current.date;
    if (
      title.length < 2 ||
      title.length > 24 ||
      excluded.test(title) ||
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
  if (action === 'confirm') {
    // One habit per category. A confirmed change of date replaces the event it names.
    if (c.kind === 'habit')
      await tx.execute(
        sql`update memory_items set state='superseded',valid_until=${at},decided_at=${at} where kind='habit' and state='confirmed' and id<>${id}`
      );
    const replaces = c.kind === 'event' ? (proposal as EventProposal).replaces : undefined;
    if (replaces)
      await tx.execute(
        sql`update memory_items set state='superseded',valid_until=${at},decided_at=${at} where id=${replaces} and kind='event' and state='confirmed'`
      );
  }
  // A rejection keeps no proposed content. Its row only blocks a replayed job from proposing it again.
  await tx.execute(sql`update memory_items set state=${state},decided_at=${at},revision=revision+1,
    proposal=case when ${state}='rejected' then null else proposal end,
    valid_until=case when ${state} in ('ended','withdrawn') then ${at}::timestamptz else valid_until end where id=${id}`);
  return { id, state, proposal: state === 'rejected' ? null : proposal, revision: revision + 1 };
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
// Upcoming confirmed events for a progress update; ended ones only for a question about the past.
// One relevant event is named. Several are listed with an instruction to ask which one is meant.
export async function eventContext(
  tx: Transaction,
  a: { memory: boolean; events: boolean; timezone: string | null },
  input: string,
  at: Date,
  language: 'zh-CN' | 'en'
) {
  const none = { lines: [] as string[], used: [] as string[], sources: [] as number[] };
  if (!a.memory || !a.events || !a.timezone) return none;
  const today = localDate(at, a.timezone);
  const rows = (
    await tx.execute<{
      id: string;
      title: string;
      date: string;
      state: string;
      source_no: number;
    }>(sql`select m.id,m.proposal->>'title' as title,m.proposal->>'date' as date,m.state,m.source_no
      from memory_items m where m.kind='event' and m.state in ('confirmed','ended','superseded') and m.proposal is not null
      order by m.proposal->>'date',m.created_at`)
  ).rows;
  const named = rows.filter(r => overlaps(r.title, input) || overlaps(input, r.title));
  const asksHistory = historyCue.test(input);
  // A rescheduled row was replaced by its new date. It is neither current nor a separate past event.
  const pool = asksHistory
    ? rows.filter(r => r.state === 'ended' || (r.state === 'confirmed' && r.date < today))
    : rows.filter(r => r.state === 'confirmed' && r.date >= today);
  if (!asksHistory && !named.length && !progressCue.test(input)) return none;
  const relevant = named.length ? pool.filter(r => named.includes(r)) : pool;
  if (!relevant.length) return none;
  const en = language === 'en';
  const label = (r: (typeof rows)[number]) => (en ? `${r.title} on ${r.date}` : `${r.date} ${r.title}`);
  if (relevant.length === 1) {
    const [r] = relevant;
    const past = asksHistory || r!.date < today || r!.state !== 'confirmed';
    return {
      lines: [
        en
          ? `The user ${past ? 'had' : 'has'} a confirmed plan: ${label(r!)}. Only the plan and date are known; do not invent other details.`
          : `用户${past ? '之前确认过的安排' : '确认过的近期安排'}：${label(r!)}。只知道安排和日期，不要编造其他细节。`
      ],
      used: [r!.id],
      sources: [r!.source_no]
    };
  }
  return {
    lines: [
      en
        ? `The user has several confirmed plans: ${relevant.map(label).join('; ')}. If it is unclear which one they mean, ask first.`
        : `用户确认过多件安排：${relevant.map(label).join('；')}。不确定指哪件时先问清楚，不要猜。`
    ],
    used: relevant.map(r => r.id),
    sources: relevant.map(r => r.source_no)
  };
}
