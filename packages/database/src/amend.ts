import { sql } from 'drizzle-orm';
import {
  amendAnswer,
  amendment,
  chosenThing,
  corrections,
  localDate,
  mayAmend,
  type AmendField,
  type AmendOutcome,
  type Change,
  type NamedChange,
  type Saved
} from '@meetmomo/momo-core';
import type { CorrectionProposal, PersonRecord } from '@meetmomo/momo-contract';
import type { Transaction } from './index.js';
import type { Source } from './memory.js';
import { said } from './notes.js';

// MOMO-US-119: “说错了，是下周日” changes the thing that was saved wrongly. The change waits in a row of its own, kind
// `correction`, tied to the thing by `subject_id`. Confirmed, it holds no content and only says that the thing also rests
// on that message, so removing the message removes the thing (`dropDependents`).
type Event = { title: string; date: string };
// `revision` is the one the change was read from: a thing that changed in between is not overwritten.
type Stored = CorrectionProposal & { revision: number };
type Thing = Saved & { revision: number; source: number; byhand?: boolean };
type Account = { events: boolean; people: boolean; timezone: string | null };

async function things(tx: Transaction, a: Account, at: Date): Promise<Thing[]> {
  const rows = (
    await tx.execute<{
      id: string;
      kind: 'event' | 'person' | 'note';
      proposal: Event | PersonRecord | null;
      value: string | null;
      revision: number;
      source_no: number;
    }>(sql`select id,kind,proposal,value,revision,source_no from memory_items where (kind='note' and state='kept')
      or (state='confirmed' and proposal is not null and ((kind='event' and ${a.events && !!a.timezone}
        and proposal->>'date'>=${localDate(at, a.timezone ?? 'UTC')}) or (kind='person' and subject_id is null and ${a.people})))
      order by proposal->>'date',source_no,id`)
  ).rows;
  const byhand = a.people
    ? (
        await tx.execute<{ id: string; name: string; aliases: string[]; relation: PersonRecord['relation'] }>(
          sql`select id,name,aliases,relation from manual_people where state='confirmed' order by created_at,id`
        )
      ).rows
    : [];
  return [
    ...rows.map(({ id, kind, proposal, value, revision, source_no: source }): Thing => {
      if (kind === 'note') return { kind, id, text: value!, revision, source };
      if (kind === 'event') return { kind, id, ...(proposal as Event), revision, source };
      const { name, aliases, relation } = proposal as PersonRecord;
      return { kind, id, name, aliases, relation, revision, source };
    }),
    ...byhand.map((person): Thing => ({ kind: 'person', ...person, revision: 0, source: 0, byhand: true }))
  ];
}
const labelOf = (thing: Thing) =>
  thing.kind === 'event' ? thing.title : thing.kind === 'note' ? thing.text : (thing.name ?? thing.aliases[0] ?? '');

// What commit has to do. Nothing is written while the answer is still being planned.
type Write = { change: Change; label: string; revision: number; turn: string; source: number; confirmed: boolean };
export type AmendPlan = {
  outcome: AmendOutcome;
  // This reply repeats what is saved, so it goes when that is forgotten.
  keys: string[];
  sources: number[];
  write?: Write[];
  // Corrections asked about in the message before.
  confirm?: string[];
  reject?: string[];
  hold?: { id: string; revision: number };
};

export async function planAmend(tx: Transaction, t: Source, a: Account, at: Date): Promise<AmendPlan | undefined> {
  const saidAt = new Date(t.message_at ?? t.received_at ?? at);
  const answer = amendAnswer(t.input);
  const chosen = chosenThing(t.input, 5);
  if (answer || chosen) {
    const before = await said(tx, t, t.source_no);
    if (!before) return;
    if (!answer) {
      // “第一件”, right after both were named with the old and the new value.
      const asked = await planned(tx, a, before.input, new Date(before.message_at ?? before.received_at));
      if (asked?.outcome.kind !== 'which') return;
      const picked = chosenThing(t.input, asked.outcome.changes.length)?.map(i => ({
        named: (asked.outcome as { changes: NamedChange[] }).changes[i]!,
        thing: asked.things[i]!
      }));
      if (!picked?.length) return;
      const [first] = picked;
      if (first!.thing.byhand) return { outcome: { kind: 'byhand', change: first!.named }, ...rests([first!.thing]) };
      const own = picked.filter(({ thing }) => !thing.byhand);
      return {
        outcome:
          own.length > 1
            ? { kind: 'all', changes: own.map(({ named }) => named) }
            : { kind: 'done', change: own[0]!.named },
        ...rests(own.map(({ thing }) => thing)),
        write: own.map(({ named, thing }) => ({
          change: named,
          label: named.label,
          revision: thing.revision,
          turn: before.id,
          source: before.source_no,
          confirmed: true
        }))
      };
    }
    const waiting = (
      await tx.execute<{ id: string; proposal: Stored; source_no: number }>(
        sql`select c.id,c.proposal,m.source_no from memory_items c join memory_items m on m.id=c.subject_id
          where c.kind='correction' and c.state='collecting' and c.turn_id=${before.id} and c.consent_version=${t.memory_version} and c.data_version=${t.data_version}
          order by c.key`
      )
    ).rows;
    const [first] = waiting;
    if (!first) return;
    const ids = waiting.map(({ id }) => id);
    const { of: kind, item: id, label, field, before: from, after } = first.proposal;
    return {
      outcome:
        answer === 'yes'
          ? { kind: 'done', change: { target: { kind, id }, label, field, before: from, after } }
          : { kind: 'kept' },
      keys: [`${kind}:${id}`],
      sources: [first.source_no],
      ...(answer === 'yes' ? { confirm: ids } : { reject: ids })
    };
  }
  // A city keeps its own rules, which also mend the places it was in before (MOMO-US-105).
  const city = corrections(t.input, saidAt, a.timezone).find(c => c.kind === 'value');
  if (city?.kind === 'value') {
    const known = await tx.execute(
      sql`select 1 from memory_items where kind='fact' and key='city' and value=${city.wrong} limit 1`
    );
    if (known.rowCount) return;
  }
  const plan = await planned(tx, a, t.input, saidAt);
  if (!plan) return;
  const { outcome, things: about } = plan;
  const [thing] = about;
  return {
    outcome,
    ...rests(about),
    ...(outcome.kind === 'ask'
      ? {
          write: [
            {
              change: outcome.change,
              label: outcome.change.label,
              revision: thing!.revision,
              turn: t.id,
              source: t.source_no,
              confirmed: false
            }
          ]
        }
      : {}),
    ...(outcome.kind === 'sensitive' ? { hold: { id: thing!.id, revision: thing!.revision } } : {})
  };
}
const rests = (list: readonly Thing[]) => ({
  keys: list.map(({ kind, id }) => `${kind}:${id}`),
  sources: list.flatMap(({ source }) => (source ? [source] : []))
});
async function planned(tx: Transaction, a: Account, input: string, at: Date) {
  // Most messages correct nothing. Nothing is read for them.
  if (!mayAmend(input)) return;
  const saved = await things(tx, a, at);
  const found = saved.length ? amendment(input, saved, at, a.timezone) : undefined;
  if (!found) return;
  const thingOf = ({ id }: Change['target']) => saved.find(thing => thing.id === id)!;
  if (found.kind === 'sensitive')
    return { outcome: { kind: 'sensitive', before: found.before } as AmendOutcome, things: [thingOf(found.target)] };
  const changes = found.kind === 'which' ? found.changes : [found.change];
  const list = changes.map(change => thingOf(change.target));
  const named = changes.map((change, i): NamedChange => ({ ...change, label: labelOf(list[i]!) }));
  const outcome: AmendOutcome =
    found.kind === 'which'
      ? { kind: 'which', changes: named }
      : { kind: list[0]!.byhand ? 'byhand' : 'ask', change: named[0]! };
  return { outcome, things: list };
}

// `false` when what the plan was made from is no longer there.
export async function applyAmend(tx: Transaction, t: Source, plan: AmendPlan, at: Date) {
  for (const { change, label, revision, turn, source, confirmed } of plan.write ?? []) {
    const { target, field, before, after } = change;
    // A second thought about the same thing takes the place of the first.
    await tx.execute(
      sql`delete from memory_items where kind='correction' and state='collecting' and subject_id=${target.id}`
    );
    const stored: Stored = { of: target.kind, item: target.id, label, field, before, after, revision };
    const [row] = (
      await tx.execute<{
        id: string;
      }>(sql`insert into memory_items(user_id,turn_id,source_no,kind,key,proposal,state,subject_id,consent_version,data_version,created_at)
        select ${t.user_id},${turn},${source},'correction','correction/'||${target.id}::text,${JSON.stringify(stored)}::jsonb,'collecting',m.id,${t.memory_version},${t.data_version},${at}
        from memory_items m where m.id=${target.id} and m.revision=${revision} and m.state in ('confirmed','kept') on conflict do nothing returning id`)
    ).rows;
    if (!row || (confirmed && !(await confirmCorrection(tx, row.id, at)))) return false;
  }
  for (const id of plan.confirm ?? []) if (!(await confirmCorrection(tx, id, at))) return false;
  for (const id of plan.reject ?? [])
    await tx.execute(sql`delete from memory_items where id=${id} and kind='correction' and state='collecting'`);
  if (plan.hold) {
    const held = await tx.execute(
      sql`update memory_items set state='held',revision=revision+1 where id=${plan.hold.id} and revision=${plan.hold.revision} and state in ('confirmed','kept')`
    );
    if (!held.rowCount) return false;
  }
  return true;
}

// The thing itself changes. No second one is added, and the wrong value stays nowhere: it was never true, so it is not
// “以前” either.
export async function confirmCorrection(tx: Transaction, id: string, at: Date) {
  const [row] = (
    await tx.execute<{ proposal: Stored; subject_id: string }>(
      sql`select proposal,subject_id from memory_items where id=${id} and kind='correction' and state='collecting' for update`
    )
  ).rows;
  if (!row) return;
  const { field, after, revision } = row.proposal;
  const [thing] = (
    await tx.execute<{ kind: string; proposal: (Event & PersonRecord) | null }>(
      sql`select kind,proposal from memory_items where id=${row.subject_id} and revision=${revision} and state in ('confirmed','kept') for update`
    )
  ).rows;
  if (!thing) return;
  if (field === 'text')
    await tx.execute(
      sql`update memory_items set value=${after},decided_at=${at},revision=revision+1 where id=${row.subject_id}`
    );
  else {
    const changed = { ...thing.proposal!, [field satisfies Exclude<AmendField, 'text'>]: after };
    if (field === 'name') changed.aliases = changed.aliases.filter(alias => alias !== after);
    await tx.execute(
      sql`update memory_items set proposal=${JSON.stringify(changed)}::jsonb,revision=revision+1 where id=${row.subject_id}`
    );
  }
  await tx.execute(
    sql`update memory_items set state='confirmed',proposal=null,decided_at=${at},revision=revision+1 where id=${id}`
  );
  return row.subject_id;
}

// Messages that still say a corrected thing the wrong way: where it was said and where it was corrected. They stay in the
// conversation for the user to read and out of what the model is given. For a plan on hold, that goes for its other dates
// too, the same ones that go with it (`allDates`).
export async function staleCorrections(tx: Transaction, conversation: string) {
  return (
    await tx.execute<{
      source_no: number;
    }>(sql`with recursive held as (select id,proposal->>'replaces' as replaces from memory_items where state='held'
      union select m.id,m.proposal->>'replaces' from memory_items m join held h on m.kind='event' and m.state<>'confirmed'
        and (m.id::text=h.replaces or m.proposal->>'replaces'=h.id::text))
      select distinct t.source_no from turns t join memory_items m on m.user_id=t.user_id
      where t.conversation_id=${conversation} and ((m.turn_id=t.id and m.id in (select id from held)) or exists(select 1 from memory_items c
        where c.kind='correction' and c.state='confirmed' and c.subject_id=m.id and t.id in (c.turn_id,m.turn_id)))`)
  ).rows.map(row => row.source_no);
}
