import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import {
  directExtraction,
  extractionRules,
  extractionSignal,
  forgetRequest,
  givesDay,
  englishPreference,
  isParentTitle,
  mayTellDay,
  mentionedPeople,
  mentions,
  overlaps,
  recalledPerReply,
  personLabelAllowed,
  personProfileAllowed,
  relationCues,
  relationEn,
  relationZh,
  respelled,
  sameTaste,
  simplified,
  spokenExtraction,
  traitReady,
  traitUncertain,
  validateExtraction,
  type KnownPerson,
  type PersonProposal,
  type RejectReason,
  type TraitProposal
} from '@meetmomo/momo-core';
import type {
  PersonChange,
  PersonEdit,
  PersonRecord,
  RelationType,
  TraitCategory,
  TraitRecord
} from '@meetmomo/momo-contract';
import { logger } from '@meetmomo/momo-probe/log';
import type { Transaction } from './index.js';
import type { Job } from './outbox.js';

// People and traits (MOMO-US-110, 111). The extraction model proposes, the validator in core decides what may be
// proposed, and only the user confirms. Keys of a proposal are hashed, so a rejected or blocked row keeps no
// readable content and still stops a replayed job from proposing the same thing again.
const digest = (text: string) => createHash('sha256').update(text.normalize('NFKC')).digest('hex').slice(0, 16);
const numbers = (ids: readonly number[]) => sql`${`{${ids.join(',')}}`}::integer[]`;

type PersonRow = { id: string; state: string; proposal: PersonRecord | null; source_no: number; sources: number[] };
export type ConfirmedPerson = KnownPerson & { state: string; sources: number[] };
// Confirmed and ended people. An ended relation still prevents a duplicate, but it cannot be ended again.
export async function confirmedPeople(tx: Transaction): Promise<ConfirmedPerson[]> {
  const rows = (
    await tx.execute<PersonRow>(sql`select m.id,m.state,m.proposal,m.source_no,
      coalesce((select array_agg(s.source_no order by s.source_no) from memory_sources s where s.item_id=m.id),array[m.source_no]) as sources
      from memory_items m where m.kind='person' and m.subject_id is null and m.state in ('confirmed','ended') and m.proposal is not null
      order by m.source_no`)
  ).rows;
  const manual = (
    await tx.execute<{
      id: string;
      name: string;
      relation: RelationType;
      aliases: string[];
      profile: PersonRecord['profile'] | null;
      state: string;
    }>(
      sql`select id,name,relation,aliases,profile,state from manual_people where state in ('confirmed','ended') order by created_at,id`
    )
  ).rows;
  return [
    ...rows.map(r => ({
      id: r.id,
      name: r.proposal!.name,
      aliases: r.proposal!.aliases,
      relation: r.proposal!.relation,
      ...(r.proposal!.profile?.favoriteColor ? { favoriteColor: r.proposal!.profile.favoriteColor } : {}),
      ended: r.state === 'ended',
      state: r.state,
      sources: r.sources
    })),
    ...manual.map(r => ({
      id: r.id,
      name: r.name,
      aliases: r.aliases,
      relation: r.relation,
      ...(r.profile?.favoriteColor ? { favoriteColor: r.profile.favoriteColor } : {}),
      ended: r.state === 'ended',
      state: r.state,
      sources: []
    }))
  ];
}

// Read under the job's guard. Nothing to extract (switches off, no cue) returns null and costs no model call.
export async function extractionPlan(tx: Transaction, job: Job) {
  const [row] = (
    await tx.execute<{
      input: string | null;
      kind: string;
      people: boolean;
      traits: boolean;
    }>(sql`select t.input,t.kind,a.people,a.traits
      from turns t join accounts a on a.user_id=t.user_id where t.id=${job.reference} and t.state='committed' and t.removed_at is null`)
  ).rows;
  if (!row?.input || row.kind !== 'normal') return null;
  // Whoever asks to have somebody forgotten is not asked to confirm them (MOMO-US-114).
  if (directExtraction(row.input) || forgetRequest(row.input)) return null;
  const known = row.people ? await confirmedPeople(tx) : [];
  const signal = extractionSignal(row.input, known);
  if (!((row.people && signal.people) || (row.traits && signal.traits))) return null;
  // Names of confirmed people go to the model only while the people switch is on.
  return { input: row.input, known };
}

type Source = { input: string; source_no: number; people: boolean; traits: boolean };
// A later message of the same conversation that was answered before this one was read.
export type Since = {
  id: string;
  source_no: number;
  input: string;
  message_at: string | null;
  timezone: string | null;
};
// Runs in the job's final transaction. The switches, the known people and the source are read again by reflect, so a
// result that arrives after a switch, consent or deletion change writes nothing it no longer may.
export async function recordExtraction(
  tx: Transaction,
  job: Job,
  row: Source,
  raw: unknown,
  at: Date,
  since: readonly Since[] = []
) {
  if (forgetRequest(row.input)) return;
  const known = row.people ? await confirmedPeople(tx) : [];
  const result = validateExtraction(row.input, raw ?? { people: [], traits: [] }, known);
  // The model goes first. The rules add what they are sure of and the model did not say, or everything when there is none.
  const spoken = spokenExtraction(row.input, known);
  const labels = (p: PersonProposal) => (p.action === 'new' ? [p.name ?? p.alias] : [p.personId]);
  const named = new Set(result.people.flatMap(labels));
  result.people.push(...spoken.people.filter(p => !labels(p).some(label => named.has(label))));
  result.traits.push(...spoken.traits.filter(t => !result.traits.some(one => sameTaste(t.value, one.value))));
  // Most messages name nobody. Without a model there is nothing to count for them.
  if (raw === undefined && !result.people.length && !result.traits.length && !result.rejected.length) return;
  // “新同事叫小唐” and right behind it “同事名字写错了 是小堂”: nobody waited yet when that was answered.
  const corrected = new Map<PersonProposal, Since[]>();
  for (const later of result.people.length ? since : []) {
    const named = result.people.flatMap((p, i) =>
      p.action === 'new' && p.name ? [{ id: `${i}`, name: p.name, relation: p.relation, p }] : []
    );
    const right = respelled(later.input, named);
    if (!right) continue;
    const p = { ...right.p, name: right.now, alias: right.p.alias.replace(right.name, right.now) };
    corrected.set(p, [...(corrected.get(right.p) ?? []), later]);
    result.people[Number(right.id)] = p;
  }
  let people = 0;
  let traits = 0;
  if (row.people)
    for (const p of result.people) {
      const id = await proposePerson(tx, job, row, p, known, at);
      if (!id) continue;
      people++;
      const by = corrected.get(p);
      if (by) await restOn(tx, job, id, [{ id: job.reference, ...row }, ...by]);
    }
  if (row.traits) for (const t of result.traits) traits += await collectTrait(tx, job, row, t, at);
  // Counts by reason only. Never the claims, the text or the model output.
  const rejected: Partial<Record<RejectReason, number>> = {};
  for (const r of result.rejected) rejected[r.reason] = (rejected[r.reason] ?? 0) + 1;
  logger.info('reflect_extraction', { job: job.id, people, traits, rejected });
}

function personKey(p: PersonProposal) {
  if (p.action === 'alias') return `alias:${p.personId}:${digest(p.alias)}`;
  if (p.action === 'profile') return `profile:${p.personId}:favoriteColor:${digest(p.favoriteColor)}`;
  if (p.action === 'end') return `end:${p.personId}`;
  // Switching between 爸爸 and 我爸 must not repeat a pending or rejected suggestion.
  return `new:${p.relation}:${digest(p.name ?? (isParentTitle(p.alias, p.relation) ? relationZh[p.relation] : p.alias))}`;
}
const traitKey = (t: TraitProposal) => `${t.category}/${digest(t.value)}`;
// Whom and what this message puts up for confirmation, by the rules alone. The reply asks, so that it says what is true. A model
// may find more afterwards, and nobody knows that yet. `known`: one of them is confirmed already.
export async function peopleHeard(tx: Transaction, input: string, a: { people: boolean; traits: boolean }) {
  const none = { waiting: [] as string[], known: false };
  if (forgetRequest(input)) return none;
  const known = a.people ? await confirmedPeople(tx) : [];
  const { people, traits } = spokenExtraction(input, known);
  const called = (p: PersonProposal) =>
    p.action === 'new'
      ? (p.name ?? p.alias)
      : p.action === 'alias'
        ? p.alias
        : p.action === 'profile'
          ? p.favoriteColor
          : (known.find(({ id }) => id === p.personId)?.name ?? relationZh[p.relation]);
  const found = [
    ...(a.people ? people.map(p => ({ key: personKey(p), title: called(p) })) : []),
    ...(a.traits
      ? traits.filter(({ stability }) => stability === 'stated_stable').map(t => ({ key: traitKey(t), title: t.value }))
      : [])
  ];
  if (!found.length) return none;
  // What the user turned down once is not asked again.
  const { rows } = await tx.execute<{ key: string; state: string }>(
    sql`select key,state from memory_items where kind in ('person','trait') and state in ('rejected','withdrawn','confirmed') and key in (${sql.join(
      found.map(({ key }) => sql`${key}`),
      sql`,`
    )})`
  );
  return {
    waiting: found.filter(({ key }) => !rows.some(row => row.key === key)).map(({ title }) => title),
    known: rows.some(({ state }) => state === 'confirmed')
  };
}

async function proposePerson(
  tx: Transaction,
  job: Job,
  source: Source,
  p: PersonProposal,
  known: readonly ConfirmedPerson[],
  at: Date
) {
  const key = personKey(p);
  let subject: string | null = null;
  let proposal: PersonRecord | PersonChange;
  if (p.action === 'new')
    proposal = {
      name: p.name,
      relation: p.relation,
      aliases: [p.alias],
      ...(p.favoriteColor
        ? { profile: { favoriteColor: p.favoriteColor }, profileSources: { favoriteColor: source.source_no } }
        : {})
    };
  else {
    const person = known.find(k => k.id === p.personId)!;
    const { name, relation } = person;
    subject = person.id;
    if (p.action === 'alias') proposal = { action: 'alias', alias: p.alias, name, relation };
    else if (p.action === 'profile') {
      // A replay of the original introduction must not revert a newer profile.
      if (person.sources.includes(source.source_no)) return;
      proposal = { action: 'profile', favoriteColor: p.favoriteColor, name, relation };
    } else proposal = { action: 'end', name, relation };
  }
  // A previous color can become current again. The validator already compared it with today's
  // profile. Still honor pending, rejected and withdrawn decisions and deduplicate job replays.
  const { rows } = await tx.execute<{
    id: string;
  }>(sql`insert into memory_items(user_id,turn_id,source_no,kind,key,proposal,state,rules,consent_version,data_version,created_at,subject_id)
    select ${job.user_id},${job.reference},${source.source_no},'person',${key},${JSON.stringify(proposal)}::jsonb,'proposed',${extractionRules},${job.consent_version},${job.data_version},${at},${subject}
    where not exists(select 1 from memory_items where kind='person' and key=${key}
      and (state in ('proposed','rejected','withdrawn') or (state='confirmed' and ${p.action !== 'profile'}) or turn_id=${job.reference}))
    on conflict do nothing returning id`);
  return rows[0]?.id;
}

// One explicit long-term statement proposes at once. Anything else collects evidence (source numbers only) until
// two conversations at least 24 hours apart agree. New evidence for a confirmed trait keeps it current.
async function collectTrait(tx: Transaction, job: Job, source: Source, t: TraitProposal, at: Date) {
  const key = traitKey(t);
  const record: TraitRecord = { category: t.category, value: t.value, stability: t.stability };
  let [item] = (
    await tx.execute<{ id: string; state: string }>(
      sql`select id,state from memory_items where kind='trait' and key=${key} and state<>'blocked' order by state in ('collecting','proposed','confirmed') desc,created_at desc limit 1`
    )
  ).rows;
  // What they liked once, and did not for a while, they can like again.
  if (item?.state === 'ended') item = undefined;
  if (item && !['collecting', 'proposed', 'confirmed'].includes(item.state)) return 0;
  // “最讨厌吃苦瓜” after “不吃苦瓜” is the same taste in other words, and one entry is enough.
  if (!item && t.category === 'diet') {
    const { rows } = await tx.execute<{ id: string; state: string; value: string }>(
      sql`select id,state,proposal->>'value' as value from memory_items where kind='trait' and key like 'diet/%' and state in ('proposed','confirmed') and proposal is not null`
    );
    item = rows.find(({ value }) => sameTaste(t.value, value));
  }
  if (!item) {
    const ready = t.stability === 'stated_stable';
    const [created] = (
      await tx.execute<{
        id: string;
      }>(sql`insert into memory_items(user_id,turn_id,source_no,kind,key,proposal,state,rules,consent_version,data_version,created_at)
        values (${job.user_id},${job.reference},${source.source_no},'trait',${key},${ready ? JSON.stringify(record) : null}::jsonb,${ready ? 'proposed' : 'collecting'},${extractionRules},${job.consent_version},${job.data_version},${at})
        on conflict do nothing returning id`)
    ).rows;
    if (!created) return 0;
    await addSource(tx, job, created.id, source.source_no);
    return ready ? 1 : 0;
  }
  await addSource(tx, job, item.id, source.source_no);
  if (item.state !== 'collecting') return 0;
  const evidence = (
    await tx.execute<{
      conversation_id: string;
      received_at: string;
    }>(sql`select t.conversation_id,t.received_at from memory_sources s
      join turns t on t.id=s.turn_id where s.item_id=${item.id} and t.state='committed' and t.removed_at is null`)
  ).rows.map(e => ({
    conversationId: e.conversation_id,
    at: new Date(e.received_at),
    stability: 'recurring' as const
  }));
  if (!(t.stability === 'stated_stable' || traitReady(evidence))) return 0;
  await tx.execute(sql`update memory_items set state='proposed',proposal=${JSON.stringify(record)}::jsonb,revision=revision+1,
    consent_version=${job.consent_version},data_version=${job.data_version},rules=${extractionRules} where id=${item.id} and state='collecting'`);
  return 1;
}
// The entry goes with each of these messages.
export async function restOn(
  tx: Transaction,
  job: Pick<Job, 'user_id'>,
  item: string,
  messages: readonly { id: string; source_no: number }[]
) {
  for (const { id, source_no } of messages)
    await tx.execute(sql`insert into memory_sources(user_id,item_id,turn_id,source_no) values (${job.user_id},${item},${id},${source_no})
      on conflict do nothing`);
}
const addSource = (tx: Transaction, job: Job, item: string, source_no: number) =>
  restOn(tx, job, item, [{ id: job.reference, source_no }]);

// ── A name put right before it was confirmed ─────────────────────────────────────────────────────────────────
// “前天提到的同事名字写错了，是乔然”. The entry that waits changes at once, so that the user confirms the right name. Nobody who
// is confirmed already is touched here (MOMO-US-119).
type Waiting = { id: string; name: string; relation: RelationType; revision: number; proposal: PersonRecord };
export type Respelled = Waiting & { now: string };
export async function waitingName(tx: Transaction, t: { user_id: string; input: string }) {
  const { rows } =
    await tx.execute<Waiting>(sql`select m.id,m.proposal->>'name' as name,m.proposal->>'relation' as relation,m.revision,m.proposal
    from memory_items m join accounts a on a.user_id=m.user_id
    where m.user_id=${t.user_id} and m.kind='person' and m.state='proposed' and m.subject_id is null and m.proposal->>'name' is not null
      and a.memory and a.people and m.data_version=a.data_version and m.consent_version=a.memory_version`);
  return rows.length ? respelled(t.input, rows) : undefined;
}
export async function respell(
  tx: Transaction,
  t: { user_id: string; id: string; source_no: number },
  found: Respelled
) {
  const { id, name, now, relation, revision, proposal } = found;
  const next = { ...proposal, name: now, aliases: proposal.aliases.map(alias => alias.replace(name, now)) };
  const { rows } = await tx.execute<{ turn_id: string; source_no: number }>(
    sql`update memory_items set proposal=${JSON.stringify(next)}::jsonb,key=${`new:${relation}:${digest(now)}`},revision=revision+1
      where id=${id} and state='proposed' and revision=${revision} returning turn_id,source_no`
  );
  // It came from both messages: who it is from the first one, and the name from this one.
  const [first] = rows;
  if (first) await restOn(tx, t, id, [{ id: first.turn_id, source_no: first.source_no }, t]);
}

// ── User decisions (memory page) ─────────────────────────────────────────────────────────────────────────────
type Locked = {
  id: string;
  kind: string;
  state: string;
  proposal: unknown;
  revision: number;
  turn_id: string;
  source_no: number;
  subject_id: string | null;
};
// Applies a confirmed alias or end to the person it names. The change row stays as the record of its source.
export async function applyPersonChange(tx: Transaction, user: string, c: Locked, at: Date) {
  const change = c.proposal as PersonChange;
  const [person] = (
    await tx.execute<{ id: string; state: string; proposal: PersonRecord }>(
      sql`select id,state,proposal from memory_items where id=${c.subject_id} and kind='person' and subject_id is null and state in ('confirmed','ended') for update`
    )
  ).rows;
  if (!person) return false;
  if (change.action === 'end' && person.state !== 'confirmed') return false;
  if (change.action === 'alias') {
    const next = withAlias(person.proposal, change.alias, c.source_no);
    await tx.execute(
      sql`update memory_items set proposal=${JSON.stringify(next)}::jsonb,revision=revision+1 where id=${person.id}`
    );
  } else if (change.action === 'profile') {
    const next = withProfile(person.proposal, change.favoriteColor, c.source_no);
    await tx.execute(
      sql`update memory_items set proposal=${JSON.stringify(next)}::jsonb,revision=revision+1 where id=${person.id}`
    );
  } else
    await tx.execute(
      sql`update memory_items set state='ended',valid_until=${at},decided_at=${at},revision=revision+1 where id=${person.id}`
    );
  await dropWaiting(tx, [person.id]);
  await tx.execute(sql`insert into memory_sources(user_id,item_id,turn_id,source_no) values (${user},${person.id},${c.turn_id},${c.source_no})
    on conflict do nothing`);
  return true;
}
function withAlias(record: PersonRecord, alias: string, source?: number): PersonRecord {
  if (alias === record.name || record.aliases.includes(alias)) return record;
  return {
    ...record,
    aliases: [...record.aliases, alias],
    ...(source === undefined ? {} : { aliasSources: { ...record.aliasSources, [alias]: source } })
  };
}
function withProfile(record: PersonRecord, favoriteColor: string, source?: number): PersonRecord {
  const profileSources =
    source === undefined
      ? Object.fromEntries(Object.entries(record.profileSources ?? {}).filter(([key]) => key !== 'favoriteColor'))
      : { ...record.profileSources, favoriteColor: source };
  return {
    ...record,
    profile: { ...record.profile, favoriteColor },
    ...(Object.keys(profileSources).length ? { profileSources } : { profileSources: undefined })
  };
}

// Rename, add or remove an alias, or merge into another person. Each names the revision the user saw. Merging is
// only ever the user's decision: the extraction never joins two people, even with the same name.
export async function editPerson(
  tx: Transaction,
  a: { user_id: string; memory: boolean },
  id: string,
  edit: PersonEdit
) {
  if (!a.memory) return;
  const lock = (target: string) =>
    tx.execute<{ id: string; state: string; proposal: PersonRecord; revision: number; source_no: number }>(
      sql`select id,state,proposal,revision,source_no from memory_items where id=${target} and kind='person' and subject_id is null and state in ('confirmed','ended') and proposal is not null for update`
    );
  const [person] = (await lock(id)).rows;
  if (!person || person.revision !== edit.revision) return;
  let record = person.proposal;
  if (edit.action === 'rename') {
    if (!personLabelAllowed(edit.name)) return;
    record = { ...record, name: edit.name, aliases: record.aliases.filter(x => x !== edit.name) };
  } else if (edit.action === 'add_alias') {
    if (!personLabelAllowed(edit.alias) || edit.alias === record.name || record.aliases.includes(edit.alias)) return;
    record = withAlias(record, edit.alias);
  } else if (edit.action === 'remove_alias') {
    if (!record.aliases.includes(edit.alias)) return;
    const rest = Object.fromEntries(
      Object.entries(record.aliasSources ?? {}).filter(([alias]) => alias !== edit.alias)
    );
    record = { ...record, aliases: record.aliases.filter(x => x !== edit.alias), aliasSources: rest };
  } else if (edit.action === 'update_profile') {
    const favoriteColor = edit.profile.favoriteColor;
    if (favoriteColor === undefined) return { id, state: person.state, proposal: record, revision: person.revision };
    const nextColor = favoriteColor?.trim();
    if (nextColor && !personProfileAllowed(nextColor)) return;
    if (nextColor) record = withProfile(record, nextColor);
    else {
      const profile = { ...record.profile };
      delete profile.favoriteColor;
      const profileSources = Object.fromEntries(
        Object.entries(record.profileSources ?? {}).filter(([key]) => key !== 'favoriteColor')
      );
      record = {
        ...record,
        ...(Object.keys(profile).length ? { profile } : {}),
        ...(Object.keys(profile).length ? {} : { profile: undefined }),
        ...(Object.keys(profileSources).length ? { profileSources } : { profileSources: undefined })
      };
    }
  } else {
    if (edit.into === id) return;
    const [into] = (await lock(edit.into)).rows;
    if (!into || into.revision !== edit.intoRevision) return;
    // Before what refers to the merged person is moved over: a change to the one is no change to the other.
    await dropWaiting(tx, [id, into.id]);
    // Every label of the merged person becomes an alias, tied to the source it came from.
    let merged = into.proposal;
    for (const label of [person.proposal.name, ...person.proposal.aliases])
      if (label) merged = withAlias(merged, label, person.proposal.aliasSources?.[label] ?? person.source_no);
    if (!merged.profile?.favoriteColor && person.proposal.profile?.favoriteColor)
      merged = withProfile(
        merged,
        person.proposal.profile.favoriteColor,
        person.proposal.profileSources?.favoriteColor ?? person.source_no
      );
    await tx.execute(
      sql`update memory_items set proposal=${JSON.stringify(merged)}::jsonb,revision=revision+1 where id=${into.id}`
    );
    await tx.execute(sql`insert into memory_sources(user_id,item_id,turn_id,source_no)
      select user_id,${into.id}::uuid,turn_id,source_no from memory_sources where item_id=${id}
      union select user_id,${into.id}::uuid,turn_id,source_no from memory_items where id=${id} on conflict do nothing`);
    await tx.execute(sql`delete from memory_sources where item_id=${id}`);
    await tx.execute(sql`update memory_items set subject_id=${into.id} where subject_id=${id}`);
    await tx.execute(
      sql`update turns set used_keys=array_replace(used_keys,${`person:${id}`},${`person:${into.id}`}) where ${`person:${id}`}=any(used_keys)`
    );
    // The merged row stays as an empty marker of its source, so a replayed job cannot propose it again.
    await tx.execute(
      sql`update memory_items set state='superseded',proposal=null,subject_id=${into.id},revision=revision+1 where id=${id}`
    );
    return { id: into.id, state: 'confirmed', proposal: merged, revision: into.revision + 1 };
  }
  await tx.execute(
    sql`update memory_items set proposal=${JSON.stringify(record)}::jsonb,revision=revision+1 where id=${id}`
  );
  await dropWaiting(tx, [id]);
  return { id, state: person.state, proposal: record, revision: person.revision + 1 };
}

// A correction that waits for an answer says how these things were and how they would be. Once one was changed in another
// way, it can only fail (MOMO-US-119). Those that go out of use altogether are left to a trigger, which works under every
// version of the program.
export async function dropWaiting(tx: Transaction, items: readonly string[]) {
  await tx.execute(
    sql`delete from memory_items where kind='correction' and state='collecting' and subject_id=any(${sql`${`{${items.join(',')}}`}::uuid[]`})`
  );
}

// ── Removal ──────────────────────────────────────────────────────────────────────────────────────────────────
// A deletion raises the data version, and what was proposed under the one before can neither be seen nor decided any
// more. So it keeps no words, and a trait goes back to its evidence. `maintain_retention` does the same after a version
// that does not.
export async function dropUndecided(tx: Transaction, user: string) {
  await tx.execute(sql`delete from memory_items where user_id=${user} and kind='correction' and state='collecting'`);
  await tx.execute(
    sql`update memory_items set state=case kind when 'trait' then 'collecting' else 'blocked' end,proposal=null
      where user_id=${user} and kind<>'fact' and (state='proposed' or (kind='told' and state='collecting'))`
  );
}

// Before a thing that was saved wrongly goes: the messages it was said and corrected in carry its key, as replies that
// used it do. They stay in the conversation for the user to read and out of what the model is given.
export async function leaveHistory(tx: Transaction, user: string, item: string) {
  await tx.execute(sql`update turns t set used_keys=array_append(t.used_keys,m.kind||':'||m.id) from memory_items m
    where m.user_id=${user} and m.id=${item} and m.kind in ('event','person','note') and t.user_id=m.user_id and t.state='committed'
      and not (m.kind||':'||m.id)=any(t.used_keys)
      and (t.id=m.turn_id or t.id in (select c.turn_id from memory_items c where c.kind='correction' and c.subject_id=m.id))`);
}

// A plan with every date it had, had besides, or is waiting to get: each date is a row of its own and all have the same
// title. One the user has in use stays a plan of its own. Anything else is only itself.
export async function allDates(tx: Transaction, user: string, item: string) {
  return (
    await tx.execute<{ id: string }>(sql`with recursive dates as (
      select id,proposal->>'replaces' as replaces from memory_items where user_id=${user} and id=${item}
      union select m.id,m.proposal->>'replaces' from memory_items m join dates d on m.user_id=${user} and m.kind='event' and m.state<>'confirmed'
        and (m.id::text=d.replaces or m.proposal->>'replaces'=d.id::text))
      select id from dates`)
  ).rows.map(({ id }) => id);
}

// A city can depend on several corrections. The original fact's source number identifies dependent replies.
export async function correctedCities(tx: Transaction, user: string, sources: readonly number[]) {
  if (!sources.length) return [];
  const nos = numbers(sources);
  return (
    await tx.execute<{ source_no: number }>(sql`select f.source_no from memory_items f
    where f.user_id=${user} and f.kind='fact' and f.key='city' and (
      exists(select 1 from turns t where t.user_id=f.user_id and t.id=f.corrected_by and t.source_no=any(${nos}))
      or exists(select 1 from memory_sources s where s.user_id=f.user_id and s.item_id=f.id and s.source_no=any(${nos})))`)
  ).rows.map(r => r.source_no);
}

// Plans, people and notes that go when these messages do: the ones said there, the ones corrected there (MOMO-US-119), a
// note with a name from there (MOMO-US-115), and a plan with a new date whose title comes from one of those.
export async function dependents(tx: Transaction, user: string, sources: readonly number[]) {
  if (!sources.length) return [];
  return (
    await tx.execute<{ id: string; kind: string }>(sql`with recursive gone as (
      select m.id,m.kind from memory_items m where m.user_id=${user} and m.kind in ('event','person','note') and (m.source_no=any(${numbers(sources)})
        or exists(select 1 from memory_items c where c.subject_id=m.id and c.kind='correction' and c.state='confirmed' and c.source_no=any(${numbers(sources)}))
        or (m.kind in ('note','event') and exists(select 1 from memory_sources s where s.item_id=m.id and s.source_no=any(${numbers(sources)}))))
      union select m.id,m.kind from memory_items m join gone g on m.user_id=${user} and m.kind='event' and m.proposal->>'replaces'=g.id::text)
      select id,kind from gone order by id`)
  ).rows;
}
// Before anything else is deleted, since the link to a correction goes with what it corrected.
export async function dropDependents(tx: Transaction, user: string, sources: readonly number[]) {
  const ids = (await dependents(tx, user, sources)).map(({ id }) => id);
  if (ids.length)
    await tx.execute(
      sql`delete from memory_items where user_id=${user} and id=any(${sql`${`{${ids.join(',')}}`}::uuid[]`})`
    );
  // What is still waiting for an answer, or was about something that stays.
  if (sources.length)
    await tx.execute(
      sql`delete from memory_items where user_id=${user} and kind='correction' and source_no=any(${numbers(sources)})`
    );
}

// What a deletion of the given source messages takes with it. A person goes with its own source, and an alias
// with the message it was learned from. A trait goes when no source remains; with some left, it moves to the
// earliest one, and an unconfirmed trait goes back to collecting if the rest no longer meets the evidence rule.
// Takes the user explicitly, so the operator's restore can run it outside row-level security.
export async function dropSources(tx: Transaction, user: string, sourceNos: readonly number[]) {
  if (!sourceNos.length) return;
  const nos = numbers(sourceNos);
  // A fact corrected by a removed message goes with it, even if a subsequent change replaced corrected_by.
  await tx.execute(sql`delete from memory_items m using memory_sources s
    where m.user_id=${user} and m.kind='fact' and m.key='city' and s.user_id=m.user_id
      and s.item_id=m.id and s.source_no=any(${nos})`);
  // Most accounts have neither people nor traits: one cheap check instead of the full pass.
  const present = await tx.execute(
    sql`select 1 from memory_items where user_id=${user} and kind in ('person','trait') limit 1`
  );
  if (!present.rowCount) return;
  await tx.execute(sql`delete from memory_items where user_id=${user} and kind='person' and source_no=any(${nos})`);
  const learned = (
    await tx.execute<{
      id: string;
      proposal: PersonRecord;
    }>(sql`select id,proposal from memory_items m where user_id=${user} and kind='person'
      and (
        (proposal->'aliasSources' is not null and exists(select 1 from jsonb_each_text(proposal->'aliasSources') e where e.value::int=any(${nos})))
        or (proposal->'profileSources' is not null and exists(select 1 from jsonb_each_text(proposal->'profileSources') e where e.value::int=any(${nos})))
      )`)
  ).rows;
  for (const p of learned) {
    const gone = Object.entries(p.proposal.aliasSources ?? {}).filter(([, n]) => sourceNos.includes(n));
    const drop = new Set(gone.map(([alias]) => alias));
    const profileSources = Object.fromEntries(
      Object.entries(p.proposal.profileSources ?? {}).filter(([, n]) => !sourceNos.includes(n))
    );
    const profile = { ...p.proposal.profile };
    if (p.proposal.profileSources?.favoriteColor !== undefined && !profileSources.favoriteColor)
      delete profile.favoriteColor;
    const record: PersonRecord = {
      ...p.proposal,
      aliases: p.proposal.aliases.filter(x => !drop.has(x)),
      aliasSources: Object.fromEntries(Object.entries(p.proposal.aliasSources ?? {}).filter(([x]) => !drop.has(x))),
      ...(Object.keys(profile).length ? { profile } : { profile: undefined }),
      ...(Object.keys(profileSources).length ? { profileSources } : { profileSources: undefined })
    };
    await tx.execute(
      sql`update memory_items set proposal=${JSON.stringify(record)}::jsonb,revision=revision+1 where id=${p.id}`
    );
  }
  await dropWaiting(
    tx,
    learned.map(({ id }) => id)
  );
  const reopened = (
    await tx.execute<{
      id: string;
    }>(sql`select distinct m.id from memory_items m join memory_sources s on s.item_id=m.id
      where m.user_id=${user} and m.kind='trait' and m.state='proposed' and m.proposal->>'stability'='recurring' and s.source_no=any(${nos})`)
  ).rows.map(r => r.id);
  await tx.execute(sql`delete from memory_sources where user_id=${user} and source_no=any(${nos})`);
  await tx.execute(
    sql`delete from memory_items m where user_id=${user} and kind='trait' and not exists(select 1 from memory_sources s where s.item_id=m.id)`
  );
  await tx.execute(sql`update memory_items m set turn_id=s.turn_id,source_no=s.source_no
    from (select distinct on (item_id) item_id,turn_id,source_no from memory_sources where user_id=${user} order by item_id,source_no) s
    where m.id=s.item_id and m.user_id=${user} and m.kind='trait' and m.source_no=any(${nos})`);
  for (const id of reopened) {
    const evidence = (
      await tx.execute<{
        conversation_id: string;
        received_at: string;
      }>(sql`select t.conversation_id,t.received_at from memory_sources s
        join turns t on t.id=s.turn_id where s.item_id=${id}`)
    ).rows.map(e => ({
      conversationId: e.conversation_id,
      at: new Date(e.received_at),
      stability: 'recurring' as const
    }));
    if (evidence.length && !traitReady(evidence))
      await tx.execute(
        sql`update memory_items set state='collecting',proposal=null,revision=revision+1 where id=${id} and state='proposed'`
      );
  }
}

// Removes a conversation's memory: every event, habit, note and fact from it or corrected by it, and whatever people
// and traits rest on its messages. A reply elsewhere that used an event, person or trait which goes with it is
// removed too, as a deletion preview would require. One that only followed such a reply stays (`carriedKeys`): nobody was
// shown what goes, and it says nothing of the thing. The API route and the operator's restore share it.
export async function removeConversationMemory(tx: Transaction, user: string, conversation: string) {
  const sources = (
    await tx.execute<{ source_no: number }>(
      sql`select source_no from turns where user_id=${user} and conversation_id=${conversation}`
    )
  ).rows.map(r => r.source_no);
  const nos = numbers(sources);
  const cities = await correctedCities(tx, user, sources);
  const derived = [
    ...(await dependents(tx, user, sources)).map(({ id, kind }) => `${kind}:${id}`),
    ...(
      await tx.execute<{ key: string }>(sql`select kind||':'||id as key from memory_items m where user_id=${user}
        and kind='trait' and not exists(select 1 from memory_sources s where s.item_id=m.id and not s.source_no=any(${nos}))`)
    ).rows.map(r => r.key)
  ];
  await dropDependents(tx, user, sources);
  await tx.execute(
    sql`delete from memory_items where user_id=${user} and kind in ('fact','event','habit','told','note') and (turn_id in(select id from turns where user_id=${user} and conversation_id=${conversation}) or corrected_by in(select id from turns where user_id=${user} and conversation_id=${conversation}))`
  );
  await dropSources(tx, user, sources);
  if (sources.length)
    await tx.execute(sql`update relations set agent_profile=agent_profile-'companionFavoriteColor'-'companionFavoriteColorSource',agent_version=agent_version+1
      where user_id=${user} and (agent_profile->>'companionFavoriteColorSource')::int=any(${numbers(sources)})`);
  if (!derived.length && !cities.length && !sources.length) return;
  for (const source of sources) derived.push(`companion-color:${source}`);
  const keys = sql`${`{${derived.map(k => JSON.stringify(k)).join(',')}}`}::text[]`;
  const touched = (
    await tx.execute<{
      conversation_id: string;
    }>(sql`update turns set state='removed',input=null,reply=null,removed_at=clock_timestamp(),lease_until=null,used_keys='{}',context_sources='{}'
      where user_id=${user} and conversation_id<>${conversation} and state<>'removed' and (
        exists(select 1 from unnest(${keys}) k where k=any(used_keys) and not k||'@'=any(used_keys))
        or ('city'=any(used_keys) and context_sources && ${numbers(cities)} and not source_no=any(${numbers(cities)}))) returning conversation_id`)
  ).rows;
  for (const id of new Set(touched.map(r => r.conversation_id)))
    await tx.execute(sql`update conversations set revision=revision+1 where id=${id} and user_id=${user}`);
}

// ── Context ──────────────────────────────────────────────────────────────────────────────────────────────────
const historyCue = /以前|之前|上次|过去|曾经|前任|分手|\b(?:before|used to|previous|former|ex)\b/i;
// The people this message names, with only a name and a relation. One label naming several people adds no
// identity: the reply asks which one is meant (as with several plans, MOMO-US-106 AC6). An ended relation is
// used only when the user asks about the past.
export async function peopleContext(
  tx: Transaction,
  a: { memory: boolean },
  input: string,
  language: 'zh-CN' | 'en',
  limit = recalledPerReply
) {
  const none = { lines: [] as string[], used: [] as string[], sources: [] as number[] };
  if (!a.memory) return none;
  const asksHistory = historyCue.test(simplified(input));
  const people = (await confirmedPeople(tx)).filter(p => !p.ended || asksHistory);
  if (!people.length) return none;
  const { single, ambiguous } = mentionedPeople(input, people);
  const en = language === 'en';
  const result = { ...none, lines: [] as string[] };
  for (const { label, person } of single.slice(0, limit)) {
    const who = person.name ?? label;
    const relation = (en ? relationEn : relationZh)[person.relation];
    if (person.ended)
      result.lines.push(
        en
          ? `${who} used to be the user's ${relation}; that relationship has ended. Mention it only about the past.`
          : `${who}曾是用户的${relation}，这段关系已经结束。只在谈到过去时提及。`
      );
    else if (person.relation === 'pet')
      result.lines.push(
        en
          ? `"${label}" is the user's pet${person.name && person.name !== label ? `, ${person.name}` : ''}, not a person.${person.favoriteColor ? ` Its favorite color is ${person.favoriteColor}.` : ''} Only the recorded name${person.favoriteColor ? ' and favorite color' : ''} are known; do not invent its story or any other relation.`
          : `「${label}」是用户的宠物${person.name && person.name !== label ? `${person.name}` : ''}，不是人。${person.favoriteColor ? `已知喜欢的颜色是${person.favoriteColor}。` : ''}只知道已记录的名字${person.favoriteColor ? '和喜欢的颜色' : ''}，不要编造它的经历，也不要推断其他关系。`
      );
    else
      result.lines.push(
        en
          ? `"${label}" is ${who}, the user's ${relation}.${person.favoriteColor ? ` Their favorite color is ${person.favoriteColor}.` : ''} Only the recorded name, relation${person.favoriteColor ? ' and favorite color' : ''} are known; do not invent anything else about them.`
          : `用户提到的「${label}」是${who}（${relation}）。${person.favoriteColor ? `已知喜欢的颜色是${person.favoriteColor}。` : ''}只知道已记录的姓名、关系${person.favoriteColor ? '和喜欢的颜色' : ''}，不要编造这个人的其他经历。`
      );
    result.used.push(`person:${person.id}`);
    result.sources.push(...person.sources);
  }
  for (const { label, people: list } of ambiguous) {
    if (result.used.length + list.length > limit) break;
    const options = list.map(p =>
      en ? `${p.name ?? label} (${relationEn[p.relation]})` : `${relationZh[p.relation]}${p.name ?? label}`
    );
    result.lines.push(
      en
        ? `"${label}" could be ${options.join(' or ')}. Do not guess which one; if it matters, ask naturally.`
        : `「${label}」可能是${options.join('，也可能是')}。不要猜是哪一位，需要时自然地问清楚。`
    );
    for (const p of list) {
      result.used.push(`person:${p.id}`);
      result.sources.push(...p.sources);
    }
  }
  return result;
}

// What a reply used of a plan, a person or a trait is kept with the revision it saw, `person:<id>@3`, next to the plain key
// that deletions look for. `seen` is that mark for the thing as it is now. One that was ended is still the same thing, only
// not to be named any more. Moved, withdrawn or forgotten, it is not in the list. `tells`: whether a message and its answer
// name it or can still say what it was: its day, who it was to the user, the color they liked.
type Pair = { input: string; reply: string };
export type UsedItem = { seen: string; names: string[]; over: boolean; tells: (pair: Pair, at: Date) => boolean };
export async function usedItems(tx: Transaction, a: { events: boolean }, keys: readonly string[]) {
  const ids = [...new Set(keys.flatMap(key => /^(?:event|person|trait):([\da-f-]{36})$/.exec(key)?.[1] ?? []))];
  if (!ids.length) return new Map<string, UsedItem>();
  const wanted = sql`any(${`{${ids.join(',')}}`}::uuid[])`;
  const rows = (
    await tx.execute<{
      kind: string;
      id: string;
      revision: number;
      ended: boolean;
      date: string | null;
      relation: RelationType | null;
      color: string | null;
      names: (string | null)[];
    }>(
      sql`select kind,id,revision,state='ended' as ended,proposal->>'date' as date,proposal->>'relation' as relation,proposal->'profile'->>'favoriteColor' as color,
          array[proposal->>'title',proposal->>'name',proposal->>'value']||array(select jsonb_array_elements_text(coalesce(proposal->'aliases','[]'))) as names from memory_items
          where id=${wanted} and kind in ('event','person','trait') and state in ('confirmed','ended') and proposal is not null
        union all select 'person',id,revision,state='ended',null,relation,profile->>'favoriteColor',array[name]||aliases from manual_people
          where id=${wanted} and state in ('confirmed','ended')`
    )
  ).rows;
  return new Map(
    rows.map(({ kind, id, revision, ended, date, relation, color, names }): [string, UsedItem] => [
      `${kind}:${id}`,
      {
        // Ending it changed nothing else about it and counted as one revision.
        seen: `${kind}:${id}@${ended ? revision - 1 : revision}`,
        names: names.filter(name => !!name) as string[],
        over: ended || (kind === 'event' && !a.events),
        tells: ({ input, reply }, at) =>
          (!!date &&
            (givesDay(input, date) || mayTellDay(reply, Math.abs(Date.parse(date) - at.getTime()) < 4 * 86400000))) ||
          (!!relation && !!relationCues[relation]?.test(simplified(reply))) ||
          (!!color && [color.replace(/(?<=.)色$/, ''), englishPreference(color)].some(shade => mentions(reply, shade)))
      }
    ])
  );
}
const says = (names: readonly string[], text: string) =>
  names.some(name => mentions(text, name) || overlaps(name, text));
export const namesItem = ({ names }: UsedItem, { input, reply }: Pair) => says(names, `${input}\n${reply}`);
// A reply that only follows from what was said before about such a thing. The plain key lets a deletion of the thing find
// it. `person:<id>@` sets it apart from a reply that used the thing or names it. The revision is there when the message
// and the reply could be wrong once the thing is changed. Without one they say nothing of it and stay.
export const carriedKeys = (items: ReadonlyMap<string, UsedItem | undefined>, pair: Pair, at: Date) =>
  [...items].flatMap(([key, item]) => {
    if (item && namesItem(item, pair)) return [key, item.seen];
    return [key, `${key}@`, ...(item?.tells(pair, at) ? [item.seen] : [])];
  });
// Which wording of it a reply rests on. `none`: on none, it only came after one that did.
export function restsOn(used: readonly string[], key: string) {
  const marks = used.filter(mark => mark.startsWith(`${key}@`));
  return marks.find(mark => mark !== `${key}@`) ?? (marks.length ? ('none' as const) : undefined);
}

// What earlier messages told of the user's plans and people, read against how these are now. `outdated`: it is not so any
// more, because the plan got another day, or the person another name, or was ended or withdrawn. That goes for the message
// it was learned from, which used nothing, and for those that named it while it waited to be confirmed. `right`: what the
// message itself puts right, such as the new day of a plan, so it stays although it used the old one. `tells`: what it is
// the source of. A plan that was withdrawn has its own rules (`withdrawnPlans`, `staleCorrections`), and one that ended did
// take place.
export type Told = { outdated: boolean; right: Set<string>; tells: string[] };
export async function toldOf(tx: Transaction, rows: readonly (Pair & { source_no: number; received_at: string })[]) {
  const result = new Map<number, Told>();
  const oldest = rows.at(-1)?.received_at;
  if (!oldest) return result;
  const items = (
    await tx.execute<{
      kind: string;
      id: string;
      state: string;
      until: string | null;
      names: string[];
      name: string | null;
      relation: RelationType | null;
      learned: number[];
      ended_by: number[];
    }>(sql`select * from (select m.kind,m.id,m.state,m.valid_until as until,m.proposal->>'name' as name,m.proposal->>'relation' as relation,
        array_remove(array[m.proposal->>'title',m.proposal->>'name']||array(select jsonb_array_elements_text(coalesce(m.proposal->'aliases','[]'))),null) as names,
        array(select m.source_no union select value::integer from jsonb_each_text(coalesce(m.proposal->'aliasSources','{}')||coalesce(m.proposal->'profileSources','{}'))) as learned,
        case when m.state='ended' then array(select source_no from memory_sources s where s.item_id=m.id) else '{}' end as ended_by
      from memory_items m where m.kind in ('event','person') and m.subject_id is null and m.proposal is not null
        and m.state in ('confirmed','ended','superseded','withdrawn')) i
      where i.learned && ${numbers(rows.map(row => row.source_no))} or i.until>=${oldest}::timestamptz`)
  ).rows;
  for (const { input, reply, source_no, received_at } of rows) {
    const text = `${input}\n${reply}`;
    const told: Told = { outdated: false, right: new Set(), tells: [] };
    const plans = items.filter(
      item => item.kind === 'event' && /^(?:confirmed|ended)$/.test(item.state) && item.learned.includes(source_no)
    );
    for (const plan of plans) told.tells.push(`event:${plan.id}`);
    for (const { kind, id, state, until, name, relation, names, learned, ended_by } of items) {
      const source = learned.includes(source_no);
      const named = says(names, text);
      const before = !!until && new Date(received_at) <= new Date(until);
      if (kind === 'event') {
        if (state !== 'superseded') continue;
        // Every date a plan had is a row of its own with the same title.
        if (plans.some(plan => plan.names[0] === names[0])) told.right.add(`event:${id}`);
        else if (source || (before && named && mayTellDay(text, true))) told.outdated = true;
      } else if (state === 'confirmed') {
        // The page keeps the old name as another way to say who it is. 我姐 is right whatever her name turns out to be.
        const called = names.some(label => mentions(text, label) && relationCues[relation!]?.test(simplified(label)));
        if (source && (name ? mentions(text, name) || called : named)) {
          told.right.add(`person:${id}`);
          told.tells.push(`person:${id}`);
        } else if (source) told.outdated = true;
      } else if (ended_by.includes(source_no) && !source) told.right.add(`person:${id}`);
      else if (source || (before && named)) told.outdated = true;
    }
    result.set(source_no, told);
  }
  return result;
}

export type TraitRow = { id: string; revision: number; proposal: TraitRecord; sources: number[]; last: string };
// Confirmed traits, newest evidence first. They apply while long-term memory is on, even after the traits
// switch is turned off, until the user withdraws them.
export async function confirmedTraits(tx: Transaction, a: { memory: boolean }): Promise<TraitRow[]> {
  if (!a.memory) return [];
  return (
    await tx.execute<TraitRow>(sql`select m.id,m.revision,m.proposal,array_agg(s.source_no order by s.source_no) as sources,max(t.received_at) as last
      from memory_items m join memory_sources s on s.item_id=m.id join turns t on t.id=s.turn_id
      where m.kind='trait' and m.state='confirmed' and m.proposal is not null group by m.id order by max(t.received_at) desc`)
  ).rows;
}
const categoryZh: Record<TraitCategory, string> = {
  routine: '作息',
  living: '生活方式',
  diet: '饮食口味',
  work_style: '工作学习方式'
};
const categoryEn: Record<TraitCategory, string> = {
  routine: 'routine',
  living: 'living situation',
  diet: 'food',
  work_style: 'work or study'
};
// Up to three current traits for a plan or advice. One with no evidence for 180 days is not used; the reply may
// ask whether it still holds.
export function traitLines(rows: readonly TraitRow[], at: Date, language: 'zh-CN' | 'en') {
  const en = language === 'en';
  const fresh = rows.filter(r => !traitUncertain(new Date(r.last), at)).slice(0, 3);
  const stale = rows.find(r => traitUncertain(new Date(r.last), at));
  const lines: string[] = [];
  const label = (r: TraitRow) =>
    en
      ? `${categoryEn[r.proposal.category]}: ${r.proposal.value}`
      : `${categoryZh[r.proposal.category]}：${r.proposal.value}`;
  if (fresh.length)
    lines.push(
      en
        ? `The user confirmed these habits: ${fresh.map(label).join('; ')}. Take them into account and say which one you relied on. Do not infer health or anything else from them, and do not invent details.`
        : `用户确认过的生活习惯：${fresh.map(label).join('；')}。安排或建议时可以考虑，并点明依据；不要据此推断健康或其他情况，也不要编造细节。`
    );
  if (stale && fresh.length < 3)
    lines.push(
      en
        ? `More than six months ago the user mentioned "${label(stale)}" and has not since. Do not plan around it; if it matters, first ask whether it still holds.`
        : `用户半年多以前提过「${label(stale)}」，之后没有再提。不要直接据此安排；如果相关，可以先问一句现在是否还是这样。`
    );
  const used = [...fresh, ...(stale && fresh.length < 3 ? [stale] : [])];
  return {
    lines,
    // Use only current, selected evidence to guide scheduling. Stale habits cannot set a time preference.
    habits: fresh.length
      ? {
          lateSleeper: fresh.some(
            ({ proposal }) =>
              proposal.category === 'routine' && /^(?:夜猫子|晚睡|night owl\b)/i.test(simplified(proposal.value))
          )
        }
      : undefined,
    used: used.flatMap(r => [`trait:${r.id}`, `trait:${r.id}@${r.revision}`]),
    sources: used.flatMap(r => r.sources)
  };
}
