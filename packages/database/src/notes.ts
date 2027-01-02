import { sql } from 'drizzle-orm';
import {
  chosenThing,
  daysNamed,
  inDistress,
  asksAboutPast,
  matchingNotes,
  noteIsOver,
  noteLimit,
  noteProblem,
  noteRequest,
  notToKeep,
  offered,
  planOfNote,
  proposals,
  sameNote,
  speaksOf,
  takesOffer,
  thingsSaid,
  withName,
  type NoteOutcome,
  type PlanNow,
  type StoredNote
} from '@meetmomo/momo-core';
import type { MemoryNote, NoteSaved } from '@meetmomo/momo-contract';
import type { Transaction } from './index.js';
import { memoryList, type Source } from './memory.js';
import { iso } from './time.js';
import { confirmedPeople, dropWaiting } from './understanding.js';
import { scopeExplained } from './unkept.js';

// MOMO-US-115: what the user asked to have remembered. One row of memory_items per thing, with the message it was said
// in as its source, so forgetting, exporting and restoring go the way of every other kind. One whose message was deleted
// while a version ran that does not know notes is left out until the sweep takes it (`memory_left_over`). `stored`: also
// while long-term memory is off. Only the export asks for that.
// `said_at`: the day its words count from. That is when they were said, also when they were asked for a message later or put
// right in a chat since, and when they were typed for what was reworded on the page.
type Row = MemoryNote & { turn_id: string; at: Date; zone: string };
async function rowsOf(tx: Transaction, stored = false): Promise<Row[]> {
  return (
    await tx.execute<
      MemoryNote & { held: boolean; others: number[] | null; turn_id: string; said_at: string; zone: string | null }
    >(sql`select m.id,m.value as text,m.revision,m.source_no,t.conversation_id,m.created_at,m.decided_at as edited_at,m.state='held' as held,m.turn_id,a.timezone as zone,
      case when m.decided_at is null or exists(select 1 from memory_items c where c.subject_id=m.id and c.kind='correction' and c.state='confirmed' and c.decided_at=m.decided_at)
        then coalesce(t.message_at,m.created_at) else m.decided_at end as said_at,
      (select array_agg(o.source_no order by o.source_no) from (select c.source_no from memory_items c where c.subject_id=m.id and c.kind='correction' and c.state='confirmed'
        union select s.source_no from memory_sources s where s.item_id=m.id) o) as others
      from memory_items m join turns t on t.id=m.turn_id join accounts a on a.user_id=m.user_id
      where m.kind='note' and (a.memory or ${stored}) and a.deleted_at is null and m.id not in (select id from memory_left_over)
      order by m.created_at desc,m.source_no desc,m.key`)
  ).rows.map(({ held, others, said_at, zone, ...note }) => ({
    ...note,
    created_at: iso(note.created_at),
    edited_at: iso(note.edited_at),
    at: new Date(said_at),
    zone: zone ?? 'UTC',
    ...(others ? { sources: [note.source_no, ...others] } : {}),
    ...(held ? { held } : {})
  }));
}

// The same thing is often there twice: “周五家长会 记一下” is a note and a plan. `first` is the plan as it was put up, and the
// rest is what became of it, through every new day it got. `moving`: the new day that waits for the user.
type Plan = {
  first: string;
  turn_id: string;
  source_no: number;
  key: string;
  id: string;
  state: string;
  title: string | null;
  date: string | null;
  revision: number;
  changed: boolean;
  decided_at: string | null;
  early: boolean | null;
  moving: string | null;
};
async function plansOf(tx: Transaction) {
  return (
    await tx.execute<Plan>(sql`with recursive plans as (
        select e.id as first,e.turn_id,e.source_no,e.key,e.id,e.state,e.proposal,e.revision,e.decided_at,e.valid_until,e.revision>(e.state='confirmed')::int as changed
          from memory_items e where e.kind='event'
        union select p.first,p.turn_id,p.source_no,p.key,m.id,m.state,m.proposal,m.revision,m.decided_at,m.valid_until,true from plans p join memory_items m on p.state='superseded'
          and m.kind='event' and m.state<>'proposed' and m.proposal->>'replaces' in (p.id::text,p.proposal->>'replaces')),
      last as (select distinct on (first) * from plans
        order by first,case state when 'confirmed' then 0 when 'ended' then 1 when 'proposed' then 2 else 3 end)
      select first,turn_id,source_no,key,id,state,proposal->>'title' as title,proposal->>'date' as date,revision,changed,decided_at,valid_until<(proposal->>'date')::date as early,
        (select w.proposal->>'date' from memory_items w join accounts a on a.user_id=w.user_id where w.kind='event' and w.state='proposed' and w.proposal->>'replaces'=l.id::text
          and w.data_version=a.data_version and w.consent_version=a.memory_version order by w.source_no desc limit 1) as moving
        from last l order by proposal->>'date',source_no,id`)
  ).rows;
}
const over = ({ state, early }: Plan) =>
  ['withdrawn', 'superseded', 'rejected', 'blocked'].includes(state) || (state === 'ended' && !!early);
// The plans a note is about: those of its own message on a day it names, and those from elsewhere that were put up under the
// same name for such a day. One that was off before the note was asked for is another one.
function plansIn(note: Row, plans: readonly Plan[]) {
  const days = daysNamed(note.text, note.at, note.zone);
  const list = plans.flatMap(plan => {
    // The key keeps what was first said, also after the plan got another day.
    const [, date, title] = /^(\d{4}-\d\d-\d\d)\/(.+)$/s.exec(plan.key) ?? [];
    const onDay = [date, plan.date].some(one => one && days.includes(one));
    const here = plan.turn_id === note.turn_id;
    if (!onDay && !(here && !days.length)) return [];
    const named = [title, plan.title].some(one => one && speaksOf(note.text, one));
    const late = over(plan) && !!plan.decided_at && new Date(plan.decided_at) <= new Date(note.created_at);
    return (here ? onDay || named : named && !late) ? [{ ...plan, title0: title, named }] : [];
  });
  const sure = list.filter(({ named }) => named);
  return { days, plans: sure.length ? sure : list };
}
// What became of them, or nothing when the note says it the way it is. “帮我记住周五家长会” stays as it was said, and with the plan
// on another day by now it would be told next to the right one (MOMO-US-119).
function nowOf(note: Row, all: readonly Plan[]): PlanNow[] {
  const { days, plans } = plansIn(note, all);
  return plans.flatMap((plan): PlanNow[] => {
    const { state, title, date, moving, title0 } = plan;
    if (over(plan)) {
      const name = title ?? title0;
      return [name && plans.some(other => other.title0 !== title0) ? { title: name, off: true } : 'off'];
    }
    if (state === 'held' || (moving && !days.includes(moving))) return ['waits'];
    const right = !!date && days.includes(date) && (title === title0 || speaksOf(note.text, title!, true));
    if (!plan.changed || right || (state !== 'confirmed' && state !== 'proposed')) return [];
    return [state === 'confirmed' ? { title: title!, date: date! } : 'waits'];
  });
}
const withNow = async (tx: Transaction, notes: Row[]) => {
  const plans = notes.length ? await plansOf(tx) : [];
  return notes.map(note => {
    const now = nowOf(note, plans);
    return now.length ? { ...note, now } : note;
  });
};
export async function noteList(tx: Transaction, stored = false): Promise<MemoryNote[]> {
  const inside = new Set(['turn_id', 'at', 'zone']);
  return (await withNow(tx, await rowsOf(tx, stored))).map(
    note => Object.fromEntries(Object.entries(note).filter(([key]) => !inside.has(key))) as MemoryNote
  );
}
// What a reply may use, with what became of the plans in it. One that is out of use waits for the user on the memory page
// (MOMO-US-119).
const usable = (notes: readonly Row[]): StoredNote[] =>
  notes
    .filter(({ held }) => !held)
    .map(({ id, text, source_no, at, now }) => ({ id, text, source: source_no, at, ...(now ? { now } : {}) }));
export const notesInUse = async (tx: Transaction, conversation?: string) =>
  usable(
    await withNow(
      tx,
      (await rowsOf(tx)).filter(note => !conversation || note.conversation_id === conversation)
    )
  );
// The notes about each of these plans, and the plans each of these notes is about, with the messages they come from. Whatever
// takes one of them away or changes it has to reach the other.
export async function twins(tx: Transaction, ids: readonly string[]) {
  const notes = await rowsOf(tx, true);
  const plans = notes.length ? await plansOf(tx) : [];
  return notes.flatMap(note =>
    plansIn(note, plans)
      .plans.filter(plan => !over(plan) && [note.id, plan.first, plan.id].some(id => ids.includes(id)))
      .map(plan => ({ note: note.id, plan: plan.id, sources: [note.source_no, plan.source_no] }))
  );
}
// What the user asked to have remembered about this plan. `only`: of everything in it that is to come, this is the last.
export async function notesAbout(tx: Transaction, plan: string) {
  const notes = (await rowsOf(tx)).filter(({ held }) => !held);
  const all = notes.length ? await plansOf(tx) : [];
  return notes.flatMap(note => {
    const open = plansIn(note, all).plans.filter(one => !over(one));
    return open.some(({ id }) => id === plan) ? [{ ...note, only: open.length === 1 }] : [];
  });
}
// Notes that no plan was made of, as plans: “家长会改到周六了” is about the note then (MOMO-US-106).
export async function notePlans(tx: Transaction, at: Date) {
  const notes = (await rowsOf(tx)).filter(({ held }) => !held);
  const plans = notes.length ? await plansOf(tx) : [];
  return notes.flatMap(note => {
    const plan = plansIn(note, plans).plans.length ? undefined : planOfNote(note.text, note.at, at, note.zone);
    return plan ? [{ ...note, ...plan }] : [];
  });
}
// What changed in a note changes in the plan it is about: its day, and its title when the changed words stand in there.
// `before`: the note as it was. `at`: when it says so.
async function followNote(tx: Transaction, before: Row, text: string, at: Date) {
  const { days, plans } = plansIn(before, await plansOf(tx));
  const now = daysNamed(text, at, before.zone);
  const [to, ...others] = now.filter(day => !days.includes(day));
  const old = before.text;
  let [from, back] = [0, 0];
  while (from < Math.min(old.length, text.length) && old[from] === text[from]) from++;
  while (back < Math.min(old.length, text.length) - from && old.at(-1 - back) === text.at(-1 - back)) back++;
  for (const { id, date, title, state } of plans) {
    if (!title || !date || !/^(?:confirmed|proposed)$/.test(state)) continue;
    const start = old.indexOf(title);
    const end = start + title.length;
    const inside = start >= 0 && start <= from && end >= old.length - back;
    const named = inside ? text.slice(start, end + text.length - old.length).trim() : title;
    const moves = to && !others.length && days.includes(date) && !now.includes(date) && speaksOf(text, named);
    const change = {
      ...(named !== title && named.length > 1 && named.length <= 24 ? { title: named } : {}),
      ...(moves ? { date: to } : {})
    };
    if (Object.keys(change).length)
      await tx.execute(
        sql`update memory_items set proposal=proposal||${JSON.stringify(change)}::jsonb,revision=revision+1 where id=${id}`
      );
  }
}
// The words of a note change: on the page, which showed it as `revision`, or by a correction in a chat.
export async function changeNote(tx: Transaction, id: string, text: string, at: Date, revision?: number) {
  const before = (await rowsOf(tx, true)).find(note => note.id === id);
  if (!before) return;
  const [row] = (
    await tx.execute<{ revision: number }>(
      sql`update memory_items set value=${text},state='kept',decided_at=${at},revision=revision+1 where id=${id} and kind='note' and revision=${revision ?? before.revision} returning revision`
    )
  ).rows;
  if (!row) return;
  await followNote(tx, before, text, revision === undefined ? before.at : at);
  return row.revision;
}
// The notes this message is about, best match first. One about a plan whose day is over is left alone.
export async function notesFor(tx: Transaction, input: string, limit: number, at: Date, zone?: string | null) {
  return matchingNotes(input, await notesInUse(tx))
    .filter(note => !zone || asksAboutPast(input) || !noteIsOver(note.text, note.at, at, zone))
    .slice(0, limit);
}

// A thing to keep and the message it was said in. `asked`: the one whose reply asked which of several to keep. `named`: the
// one that says who “她” is. The note holds that name, so it goes with that message as well.
// `at`: when it was said, for one from a message before.
export type NewNote = {
  text: string;
  turn: string;
  source: number;
  at?: Date;
  asked?: string;
  named?: { turn: string; source: number };
};
export type NotePlan = {
  outcome: NoteOutcome;
  keep: NewNote[];
  // Notes the reply repeats although it keeps nothing new. It goes when they are forgotten, and its words leave the
  // history when they are reworded.
  rests?: { keys: string[]; sources: number[] };
  // Everything asked for has a place of its own already, such as a name. These words are read by those rules.
  facts?: string;
};

// The user's last message in this conversation, under the same consent and data versions.
export async function said(tx: Transaction, t: Source, before: number) {
  return (
    await tx.execute<{ id: string; input: string; source_no: number; received_at: string; message_at: string | null }>(
      sql`select id,input,source_no,received_at,message_at from turns where user_id=${t.user_id} and conversation_id=${t.conversation_id} and state='committed' and kind='normal'
        and removed_at is null and memory_version=${t.memory_version} and data_version=${t.data_version} and source_no<${before} order by source_no desc limit 1`
    )
  ).rows[0];
}

// What to do about “帮我记住…”, or nothing when the message is not that. Read only: `keepNotes` writes on commit.
export async function planNote(tx: Transaction, t: Source, enabled: boolean, at: Date): Promise<NotePlan | undefined> {
  const request = noteRequest(t.input);
  const none = (kind: 'off' | 'sensitive' | 'rules' | 'manner' | 'remind' | 'long' | 'full' | 'nothing'): NotePlan => ({
    outcome: { kind },
    keep: []
  });
  // The answer to “which one”, right after it was asked. “第一件” means nothing anywhere else.
  const chosen = async (): Promise<NewNote[] | undefined> => {
    if (!enabled || !chosenThing(t.input, 5)) return;
    const asked = await said(tx, t, t.source_no);
    if (!asked || noteRequest(asked.input)?.kind !== 'previous') return;
    const before = await said(tx, t, asked.source_no);
    const list = before ? thingsSaid(before.input) : [];
    return list.length > 1
      ? chosenThing(t.input, list.length)?.map(i => ({
          text: list[i]!,
          turn: before!.id,
          source: before!.source_no,
          at: new Date(before!.message_at ?? before!.received_at),
          asked: asked.id
        }))
      : undefined;
  };
  // Those of these words that are kept already.
  const known = (notes: readonly MemoryNote[], texts: readonly string[]) => {
    const same = notes.filter(note => !note.held && texts.some(text => sameNote(note.text, text)));
    return same.length
      ? { rests: { keys: same.map(({ id }) => `note:${id}`), sources: same.map(({ source_no }) => source_no) } }
      : {};
  };
  // “要我记下来吗” and then “好啊”. What they agreed to is what they said before it, with the day and the name that belong to it.
  const agreed = async (): Promise<NewNote[] | undefined> => {
    if (!enabled || (request && request.kind !== 'previous')) return;
    const asked = await said(tx, t, t.source_no);
    if (!asked || inDistress(asked.input)) return;
    const [offer] = (await tx.execute<{ reply: string | null }>(sql`select reply from turns where id=${asked.id}`))
      .rows;
    if (!takesOffer(offer?.reply ?? '', t.input)) return;
    const before = await said(tx, t, asked.source_no);
    const earlier = before && !inDistress(before.input) && !notToKeep(before.input) ? before : undefined;
    const { text, both } = offered(asked.input, earlier?.input);
    if (!text) return;
    const people = (await confirmedPeople(tx)).filter(person => !person.ended);
    const alone = withName(text, [asked.input], people);
    const whole = withName(text, [asked.input, ...(earlier ? [earlier.input] : [])], people);
    return [
      {
        text: whole,
        turn: asked.id,
        source: asked.source_no,
        at: new Date(asked.message_at ?? asked.received_at),
        ...(earlier && (both || whole !== alone) ? { named: { turn: earlier.id, source: earlier.source_no } } : {})
      }
    ];
  };
  let things = (await chosen()) ?? (await agreed());
  if (!things && request?.kind === 'note') things = [{ text: request.text, turn: t.id, source: t.source_no }];
  else if (!things && request?.kind === 'previous') {
    if (!enabled) return none('off');
    const before = await said(tx, t, t.source_no);
    const list = before ? thingsSaid(before.input) : [];
    // “帮我记住这个” after a goodbye: how to phrase a request is no answer to that, so the reply model reads it.
    if (before && inDistress(before.input)) return;
    if (!before || !list.length) return none('nothing');
    if (list.length > 1)
      return { outcome: { kind: 'which', texts: list }, keep: [], ...known(await noteList(tx), list) };
    const at = new Date(before.message_at ?? before.received_at);
    things = [{ text: list[0]!, turn: before.id, source: before.source_no, at }];
  }
  if (!things)
    return request && request.kind !== 'note' && request.kind !== 'previous' ? none(request.kind) : undefined;
  for (const { text } of things) {
    const problem = noteProblem(text);
    if (problem) return none(problem);
  }
  if (!enabled) return none('off');
  // “帮我记住我叫小林” is a name, and a second copy as a note would still say the old one after a change. “我的全名是王雷” is a
  // note when the name on record is another one.
  const words = things.map(({ text }) => text);
  if (things.length === 1) {
    const parts = words[0]!.split(/[,，。.;；]/).filter(part => part.trim());
    const name = (await memoryList(tx, at)).find(f => f.fact_key === 'name' && f.active)?.value;
    const isFact = (part: string) =>
      proposals(part, at, undefined, undefined, undefined, undefined, name).some(fact => fact.value !== null);
    if (parts.every(isFact))
      return { outcome: { kind: 'kept', texts: words, first: false }, keep: [], facts: words[0]! };
  }
  const notes = await noteList(tx);
  // “她不吃香菜 记一下”, after “我小姑子回来了”: who she is stands in this message or the one before it.
  if (request?.kind === 'note' && things[0]!.turn === t.id) {
    const before = await said(tx, t, t.source_no);
    const people = (await confirmedPeople(tx)).filter(person => !person.ended);
    const earlier = before && !inDistress(before.input) && !notToKeep(before.input) ? [before.input] : [];
    const text = withName(request.text, [t.input, ...earlier], people);
    const own = withName(request.text, [t.input], people);
    const named = text === own ? undefined : { turn: before!.id, source: before!.source_no };
    if (!noteProblem(text)) things = [{ ...things[0]!, text, ...(named ? { named } : {}) }];
  }
  // One whose plan is off or on another day is not what is asked for now.
  const stand = (await notesInUse(tx)).filter(({ now }) => !now);
  const fresh = things.filter(({ text }) => !stand.some(note => sameNote(note.text, text)));
  const texts = things.map(({ text }) => text);
  if (!fresh.length) return { outcome: { kind: 'known', texts }, keep: [], ...known(notes, texts) };
  if (notes.length + fresh.length > noteLimit) return none('full');
  return {
    outcome: {
      kind: 'kept',
      texts: fresh.map(({ text }) => text),
      first: !notes.length && !(await scopeExplained(tx, t.user_id)),
      ...(request?.kind === 'note' && request.less ? { less: true } : {})
    },
    keep: fresh
  };
}
// The ids of what was kept. `undefined` when something else took the last places meanwhile.
export async function keepNotes(tx: Transaction, t: Source, keep: readonly NewNote[], at: Date) {
  const ids: string[] = [];
  for (const { text, turn, source, asked, named } of keep) {
    // One message can hold several things, asked for one at a time.
    const [row] = (
      await tx.execute<{
        id: string;
      }>(sql`insert into memory_items(user_id,turn_id,source_no,kind,key,value,state,consent_version,data_version,created_at)
        select ${t.user_id},${turn},${source},'note','note/'||(select count(*) from memory_items where user_id=${t.user_id} and kind='note' and turn_id=${turn}),
          ${text},'kept',${t.memory_version},${t.data_version},${at}
        where (select count(*) from memory_items where user_id=${t.user_id} and kind='note')<${noteLimit}
        on conflict do nothing returning id`)
    ).rows;
    if (!row) return;
    ids.push(row.id);
    if (named)
      await tx.execute(sql`insert into memory_sources(user_id,item_id,turn_id,source_no)
        values (${t.user_id},${row.id},${named.turn},${named.source}) on conflict do nothing`);
    // The question before it named the thing too.
    if (asked)
      await tx.execute(
        sql`update turns set used_keys=array_append(used_keys,${`note:${row.id}`}) where id=${asked} and user_id=${t.user_id} and state='committed'`
      );
  }
  return ids;
}

// A rewording from the memory page. The same limits apply as when it is said. `undefined`: the page showed an old state.
export async function rewordNote(
  tx: Transaction,
  a: { memory: boolean },
  id: string,
  revision: number,
  text: string,
  at: Date
): Promise<NoteSaved | undefined> {
  if (!a.memory) return;
  const notes = await noteList(tx);
  const note = notes.find(n => n.id === id);
  if (!note || note.revision !== revision) return;
  const refused = noteProblem(text) ?? (notes.some(n => n.id !== id && sameNote(n.text, text)) ? 'known' : undefined);
  if (refused) return { id, text: note.text, revision, refused };
  const now = await changeNote(tx, id, text, at, revision);
  if (now === undefined) return;
  await dropWaiting(tx, [id]);
  return { id, text, revision: now };
}
// Messages that still carry the words from before a rewording: where it was said, and replies that used it until then,
// also one that was being written at that moment. They stay in the conversation for the user to read and out of what the
// model is given.
export async function staleNotes(tx: Transaction, conversation: string) {
  return new Set(
    (
      await tx.execute<{
        source_no: number;
      }>(sql`select t.source_no from turns t join memory_items m on m.user_id=t.user_id and m.kind='note' and m.revision>0
        where t.conversation_id=${conversation} and (t.id=m.turn_id or (('note:'||m.id)=any(t.used_keys) and t.received_at<=m.decided_at))`)
    ).rows.map(row => row.source_no)
  );
}
