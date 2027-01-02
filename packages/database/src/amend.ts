import { sql } from 'drizzle-orm';
import {
  amendAnswer,
  amendAsked,
  amendment,
  amendReply,
  changeProblem,
  chosenThing,
  corrections,
  denies,
  cityInEnglish,
  englishPreference,
  localDate,
  mayAmend,
  misstatement,
  overlaps,
  proposals,
  relationEn,
  relationZh,
  thingsToForget,
  type AmendField,
  type AmendOutcome,
  type Change,
  type FactKey,
  type NamedChange,
  type ReplyLanguage,
  type Saved
} from '@meetmomo/momo-core';
import type { CorrectionProposal, PersonRecord } from '@meetmomo/momo-contract';
import type { Transaction } from './index.js';
import { colorOf, knowsCity, memoryList, namingColor, savedFacts, type Source } from './memory.js';
import { changeNote, said, twins } from './notes.js';
import { allDates } from './understanding.js';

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
  hold?: { id: string; revision: number }[];
  // A confirmed plan that is off, after the user said so twice.
  drop?: { id: string; revision: number };
};
// The question is out of date. Nothing changes, and the answer is written, so no model can say otherwise.
const gone = (waiting: string[] = []): AmendPlan => ({
  outcome: { kind: 'gone' },
  keys: [],
  sources: [],
  ...(waiting.length ? { reject: waiting } : {})
});
// Only a plan or a note can be put on hold, and the database refuses anything else for good.
const held = (picked: readonly { before: string; thing: Thing }[]): AmendPlan => {
  const list = picked.filter(({ thing }) => thing.kind !== 'person');
  const [before, ...also] = list.map(item => item.before);
  if (before === undefined) return gone();
  return {
    outcome: { kind: 'sensitive', before, ...(also.length ? { also } : {}) },
    ...rests(list.map(({ thing }) => thing)),
    hold: list.map(({ thing: { id, revision } }) => ({ id, revision }))
  };
};

export async function planAmend(tx: Transaction, t: Source, a: Account, at: Date): Promise<AmendPlan | undefined> {
  const saidAt = new Date(t.message_at ?? t.received_at ?? at);
  const answer = amendAnswer(t.input);
  const chosen = chosenThing(t.input, 5);
  if (answer || chosen) {
    const before = await said(tx, t, t.source_no);
    if (!before) return;
    const [asking] = (await tx.execute<{ reply: string | null }>(sql`select reply from turns where id=${before.id}`))
      .rows;
    const question = amendAsked(asking?.reply ?? '');
    if (!answer) {
      if (question !== 'which') return;
      // “第一件”, right after both were named. What is there now is looked up again, and has to be word for word what the
      // user was shown: with another one gone from the list, “第一件” would be a different thing.
      const asked = await planned(tx, a, before.input, new Date(before.message_at ?? before.received_at));
      if (!asked || !languages.some(language => amendReply(language, asked.outcome) === asking!.reply)) return gone();
      const { outcome, things: listed } = asked;
      const picks = chosenThing(t.input, listed.length);
      if (!picks?.length) return;
      if (outcome.kind === 'withheld')
        return held(picks.map(i => ({ before: outcome.befores[i]!, thing: listed[i]! })));
      if (outcome.kind !== 'which') return;
      const picked = picks.map(i => ({ named: outcome.changes[i]!, thing: listed[i]! }));
      // Never written without looking at the new words themselves, however they came to be offered.
      if (picked.some(({ named }) => changeProblem(named)))
        return held(picked.map(({ named, thing }) => ({ before: named.before, thing })));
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
    // `fits`: the same condition as in confirmCorrection. A thing that was reworded, withdrawn, held or removed since the
    // question is not the one that was asked about.
    const waiting = (
      await tx.execute<{ id: string; proposal: Stored; source_no: number; fits: boolean }>(
        sql`select c.id,c.proposal,m.source_no,m.state in ('confirmed','kept') and m.revision=(c.proposal->>'revision')::int as fits
          from memory_items c join memory_items m on m.id=c.subject_id
          where c.kind='correction' and c.state='collecting' and c.turn_id=${before.id} and c.consent_version=${t.memory_version} and c.data_version=${t.data_version}
          order by c.key`
      )
    ).rows;
    const ids = waiting.map(({ id }) => id);
    const [first] = waiting;
    if (answer === 'yes' && !(first && waiting.every(({ fits }) => fits)))
      return first || question === 'ask' ? gone(ids) : undefined;
    if (!first) return;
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
  if (!mayAmend(t.input) || (await ownFact(tx, t, saidAt, at, a.timezone))) return;
  const plan = await planned(tx, a, t.input, saidAt);
  if (!plan) return;
  const { outcome, things: about } = plan;
  const [thing] = about;
  if (outcome.kind === 'sensitive') return held([{ before: outcome.before, thing: thing! }]);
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
      : {})
  };
}
// A city, a color, an interest and a name keep their own rules, which change them at once (MOMO-US-102, 105). A note or a
// plan that has the same word in it is not what was misstated.
async function ownFact(tx: Transaction, t: Source, saidAt: Date, at: Date, timezone: string | null) {
  const city = corrections(t.input, saidAt, timezone).find(c => c.kind === 'value');
  if (city?.kind === 'value' && (await knowsCity(tx, t, city.wrong))) return true;
  const facts = await memoryList(tx, at);
  const wrong = misstatement(await namingColor(tx, t, colorOf(facts), at));
  const stated = wrong ? proposals(wrong.text, at).filter(({ value }) => value !== null) : [];
  if (!stated.length) return false;
  // What is denied has to be what is on record, or something else was misstated: “我住在桂花园，不是梅花园” with 杭州 saved. Several
  // interests can be right at the same time, so the wrong one has to be named. There is one of each of the others.
  return facts.some(
    ({ fact_key: key, value, active }) =>
      active &&
      !!value &&
      ((wrong!.denied.length && !(wrong!.about && key === 'color')) || key === 'preference'
        ? denies(wrong!, value) && stated.some(fact => fact.key === key)
        : stated.some(fact => fact.key === key && fact.value !== value))
  );
}
const rests = (list: readonly Thing[]) => ({
  keys: list.map(({ kind, id }) => `${kind}:${id}`),
  sources: list.flatMap(({ source }) => (source ? [source] : []))
});
// MOMO-US-114: the one stored thing that “忘掉我的名字” is about, so the answer can lead to it. When several fit, or none, it
// says how to forget any of them. Nothing is deleted here.
export type Forgettable = { kind: FactKey | Saved['kind']; name: string };
export async function oneToForget(tx: Transaction, t: Source, a: Account, at: Date, language: ReplyLanguage) {
  const facts = (await savedFacts(tx, t, at, 'all')).map(({ fact_key: key, value, source_no: source }) => ({
    key,
    value: value!,
    shown: language !== 'en' ? value! : key === 'city' ? cityInEnglish(value!) : englishPreference(value!),
    source
  }));
  const found = thingsToForget(t.input, facts, await things(tx, a, at));
  const [key] = found.facts;
  const [thing] = found.things;
  if (found.facts.length + found.things.length !== 1) return;
  if (key) {
    const own = facts.filter(fact => fact.key === key);
    return {
      item: { kind: key, name: own.map(({ shown }) => shown).join(language === 'en' ? ', ' : '、') } as Forgettable,
      keys: [key],
      sources: own.map(({ source }) => source)
    };
  }
  const label =
    labelOf(thing!) || (thing!.kind === 'person' ? (language === 'en' ? relationEn : relationZh)[thing!.relation] : '');
  return { item: { kind: thing!.kind, name: label } as Forgettable, ...rests([thing!]) };
}
// MOMO-US-115: “我的名字你不用记了” may name what is in use already, and not what was just said.
export async function namesSaved(tx: Transaction, t: Source, a: Account, at: Date) {
  const facts = (await savedFacts(tx, t, at, 'all')).map(({ fact_key: key, value }) => ({
    key,
    value: value!,
    shown: value!
  }));
  const found = thingsToForget(t.input, facts, await things(tx, a, at));
  return found.facts.length + found.things.length > 0;
}
// “东门在施工 那个你别记了”: the words in front may name what they asked to have remembered.
export const namesNote = async (tx: Transaction, a: Account, at: Date, old: string) =>
  (await things(tx, a, at)).some(thing => thing.kind === 'note' && overlaps(thing.text, old));
const languages = ['zh-CN', 'en'] as const;
// “家长会是周六，不是周五” fits the plan and the note that says the same. The plan is asked about, and the note follows it.
async function once(tx: Transaction, found: NonNullable<ReturnType<typeof amendment>>) {
  if (found.kind !== 'which' && found.kind !== 'withheld') return found;
  const list: readonly { target: Change['target'] }[] = found.kind === 'which' ? found.changes : found.things;
  const plans = list.flatMap(({ target }) => (target.kind === 'event' ? [target.id] : []));
  if (!plans.length || plans.length === list.length) return found;
  const same = new Set((await twins(tx, plans)).filter(({ plan }) => plans.includes(plan)).map(({ note }) => note));
  const own = <T extends { target: Change['target'] }>(from: readonly T[]) =>
    from.filter(({ target }) => !same.has(target.id));
  if (found.kind === 'withheld') {
    const things = own(found.things);
    const [one] = things;
    return things.length === 1 ? { kind: 'sensitive' as const, ...one! } : { ...found, things };
  }
  const changes = own(found.changes);
  return changes.length === 1 ? { kind: 'change' as const, change: changes[0]! } : { ...found, changes };
}
async function planned(tx: Transaction, a: Account, input: string, at: Date) {
  // Most messages correct nothing. Nothing is read for them.
  if (!mayAmend(input)) return;
  const saved = await things(tx, a, at);
  const all = saved.length ? amendment(input, saved, at, a.timezone) : undefined;
  const found = all && (await once(tx, all));
  if (!found) return;
  const thingOf = ({ id }: Change['target']) => saved.find(thing => thing.id === id)!;
  if (found.kind === 'sensitive')
    return { outcome: { kind: 'sensitive', before: found.before } as AmendOutcome, things: [thingOf(found.target)] };
  if (found.kind === 'withheld')
    return {
      outcome: { kind: 'withheld', befores: found.things.map(({ before }) => before) } as AmendOutcome,
      things: found.things.map(({ target }) => thingOf(target))
    };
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
  if (plan.drop) {
    const { id, revision } = plan.drop;
    const gone = await tx.execute(
      sql`update memory_items set state='withdrawn',decided_at=${at},valid_until=${at},revision=revision+1 where id=${id} and revision=${revision} and state='confirmed'`
    );
    if (!gone.rowCount) return false;
    await tx.execute(
      sql`update memory_items set state='rejected',proposal=null,decided_at=${at},revision=revision+1 where kind='event' and state='proposed' and proposal->>'replaces'=${id}`
    );
  }
  for (const { id, revision } of plan.hold ?? []) {
    const stopped = await tx.execute(
      sql`update memory_items set state='held',revision=revision+1 where id=${id} and revision=${revision} and state in ('confirmed','kept')`
    );
    if (!stopped.rowCount) return false;
  }
  return true;
}

// The thing itself changes. No second one is added, and the wrong value stays nowhere: it was never true, so it is not
// “以前” either.
export async function confirmCorrection(tx: Transaction, id: string, at: Date) {
  const [row] = (
    await tx.execute<{ proposal: Stored; subject_id: string; user_id: string }>(
      sql`select proposal,subject_id,user_id from memory_items where id=${id} and kind='correction' and state='collecting' for update`
    )
  ).rows;
  if (!row) return;
  const { field, before, after, revision } = row.proposal;
  const [thing] = (
    await tx.execute<{ kind: string; proposal: (Event & PersonRecord) | null }>(
      sql`select kind,proposal from memory_items where id=${row.subject_id} and revision=${revision} and state in ('confirmed','kept') for update`
    )
  ).rows;
  if (!thing) return;
  if (field === 'text') await changeNote(tx, row.subject_id, after, at);
  else {
    const changed = { ...thing.proposal!, [field satisfies Exclude<AmendField, 'text'>]: after };
    if (field === 'name') changed.aliases = changed.aliases.filter(alias => alias !== after);
    await tx.execute(
      sql`update memory_items set proposal=${JSON.stringify(changed)}::jsonb,revision=revision+1 where id=${row.subject_id}`
    );
  }
  // A plan has the same title at every date it had or waits to get, so there it was just as wrong. Each of these rows gets
  // a correction of its own, which keeps the message it comes from out of what the model is given. A date was wrong in one
  // row only, and the others stay as they are.
  if (field === 'title') {
    const dates = await allDates(tx, row.user_id, row.subject_id);
    await tx.execute(sql`with others as (update memory_items set proposal=proposal||jsonb_build_object('title',${after}::text),revision=revision+1
        where id=any(${sql`${`{${dates.join(',')}}`}::uuid[]`}) and id<>${row.subject_id} and proposal->>'title'=${before} returning id)
      insert into memory_items(user_id,turn_id,source_no,kind,key,state,subject_id,consent_version,data_version,created_at)
      select c.user_id,c.turn_id,c.source_no,'correction','correction/'||o.id::text,'collecting',o.id,c.consent_version,c.data_version,c.created_at
      from others o cross join memory_items c where c.id=${id} on conflict do nothing`);
    await tx.execute(sql`update memory_items c set state='confirmed',decided_at=${at},revision=c.revision+1 from memory_items own
      where own.id=${id} and c.id<>own.id and c.kind='correction' and c.state='collecting' and c.turn_id=own.turn_id and c.proposal is null`);
  }
  await tx.execute(
    sql`update memory_items set state='confirmed',proposal=null,decided_at=${at},revision=revision+1 where id=${id}`
  );
  return row.subject_id;
}

// The plans the user withdrew since `from`, and when. What was said about one until then is left out of what the model is
// given (MOMO-US-016). Only the title tells what it was about, so the caller looks for that.
export async function withdrawnPlans(tx: Transaction, from: string) {
  return (
    await tx.execute<{ title: string; until: string }>(
      sql`select proposal->>'title' as title,valid_until as until from memory_items
        where kind='event' and state='withdrawn' and valid_until>=${from}::timestamptz`
    )
  ).rows;
}

// Messages that still say a corrected thing the wrong way: where it was said and where it was corrected. They stay in the
// conversation for the user to read and out of what the model is given. So does a plan the user withdrew, which they were
// told is not used any more (MOMO-US-016). For a plan on hold or withdrawn, that goes for its other dates too, the same
// ones that go with it (`allDates`). One that still waits is known from these messages only, so they stay.
export async function staleCorrections(tx: Transaction, conversation: string) {
  // Every reply asks this, so it starts from the few wrong items. Comparing each message with each item took longer than
  // a statement may in a long conversation, and it never got another reply. Row security keeps all of it to one account.
  return (
    await tx.execute<{
      source_no: number;
    }>(sql`with recursive held as (select id,turn_id,proposal->>'replaces' as replaces from memory_items
        where state='held' or (kind='event' and state='withdrawn')
      union select m.id,m.turn_id,m.proposal->>'replaces' from memory_items m join held h on m.kind='event' and m.state<>'confirmed'
        and (m.id::text=h.replaces or m.proposal->>'replaces'=h.id::text)),
      wrong as (select turn_id from held union select unnest(array[c.turn_id,m.turn_id]) from memory_items c
        join memory_items m on m.id=c.subject_id where c.kind='correction' and c.state='confirmed' and m.state<>'proposed')
      select source_no from turns where conversation_id=${conversation} and id in (select turn_id from wrong)`)
  ).rows.map(row => row.source_no);
}
