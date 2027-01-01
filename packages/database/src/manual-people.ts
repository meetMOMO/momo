import { sql } from 'drizzle-orm';
import { personLabelAllowed, personProfileAllowed } from '@meetmomo/momo-core';
import type { PersonEdit, PersonRecord, RelationType } from '@meetmomo/momo-contract';
import type { Transaction } from './index.js';
import { iso } from './time.js';
import { dropWaiting } from './understanding.js';

type ManualRow = {
  id: string;
  name: string;
  relation: RelationType;
  aliases: string[];
  profile: PersonRecord['profile'] | null;
  state: string;
  revision: number;
  created_at: string;
  updated_at: string;
};

export type ManualPerson = {
  id: string;
  state: string;
  proposal: PersonRecord;
  revision: number;
  created_at: string;
};

function record(row: Pick<ManualRow, 'name' | 'relation' | 'aliases' | 'profile'>): PersonRecord {
  return {
    name: row.name,
    relation: row.relation,
    aliases: row.aliases ?? [],
    ...(row.profile ? { profile: row.profile } : {})
  };
}

export async function manualPeople(tx: Transaction, user: string): Promise<ManualPerson[]> {
  const rows = (
    await tx.execute<ManualRow>(sql`select id,name,relation,aliases,profile,state,revision,created_at,updated_at
      from manual_people where user_id=${user} and state in ('confirmed','ended') order by created_at,id`)
  ).rows;
  return rows.map(row => ({
    id: row.id,
    state: row.state,
    proposal: record(row),
    revision: row.revision,
    created_at: iso(row.created_at)
  }));
}

export async function createManualPerson(
  tx: Transaction,
  account: { user_id: string; memory: boolean; people: boolean },
  name: string,
  relation: RelationType
) {
  if (!account.memory || !account.people || !personLabelAllowed(name)) return;
  const id = crypto.randomUUID();
  const [row] = (
    await tx.execute<ManualRow>(sql`insert into manual_people(user_id,id,name,relation)
      values (${account.user_id},${id},${name},${relation})
      returning id,name,relation,aliases,profile,state,revision,created_at,updated_at`)
  ).rows;
  if (!row) return;
  return {
    id: row.id,
    name: row.name,
    relation: row.relation,
    label: row.name,
    revision: row.revision
  };
}

function withAlias(row: ManualRow, alias: string) {
  if (row.aliases.includes(alias) || row.name === alias) return row;
  return { ...row, aliases: [...row.aliases, alias] };
}

// Into another one added by hand, or into one Momo noted. Never the other way round: the page offers only these, because
// what was noted keeps its sources and a person added by hand has none.
async function merge(
  tx: Transaction,
  user: string,
  person: ManualRow,
  { into, intoRevision }: Extract<PersonEdit, { action: 'merge' }>
) {
  if (into === person.id) return;
  const [byHand] = (
    await tx.execute<{ id: string; state: string; proposal: PersonRecord; revision: number }>(
      sql`select id,state,revision,jsonb_strip_nulls(jsonb_build_object('name',name,'relation',relation,'aliases',aliases,'profile',profile)) as proposal
        from manual_people where user_id=${user} and id=${into} for update`
    )
  ).rows;
  const target =
    byHand ??
    (
      await tx.execute<{ id: string; state: string; proposal: PersonRecord; revision: number }>(
        sql`select id,state,proposal,revision from memory_items where user_id=${user} and id=${into} and kind='person' and subject_id is null and state in ('confirmed','ended') and proposal is not null for update`
      )
    ).rows[0];
  if (!target || target.revision !== intoRevision) return;
  const aliases = [...target.proposal.aliases];
  for (const alias of [person.name, ...person.aliases])
    if (alias && alias !== target.proposal.name && !aliases.includes(alias)) aliases.push(alias);
  const profile = target.proposal.profile ?? person.profile ?? undefined;
  const proposal: PersonRecord = { ...target.proposal, aliases, ...(profile ? { profile } : {}) };
  if (byHand)
    await tx.execute(
      sql`update manual_people set aliases=${sql.param(aliases)},profile=${profile ? JSON.stringify(profile) : null},revision=revision+1,updated_at=clock_timestamp() where user_id=${user} and id=${into}`
    );
  else {
    // What waits for an answer says how this one was before.
    await dropWaiting(tx, [into]);
    await tx.execute(
      sql`update memory_items set proposal=${JSON.stringify(proposal)}::jsonb,revision=revision+1 where user_id=${user} and id=${into}`
    );
  }
  // A reply that used the merged one goes when the other one is forgotten (MOMO-US-103).
  await tx.execute(
    sql`update turns set used_keys=array_replace(used_keys,${`person:${person.id}`},${`person:${into}`}) where user_id=${user} and ${`person:${person.id}`}=any(used_keys)`
  );
  await tx.execute(sql`delete from manual_people where user_id=${user} and id=${person.id}`);
  return { id: into, state: target.state, proposal, revision: target.revision + 1 };
}

export async function editManualPerson(
  tx: Transaction,
  account: { user_id: string; memory: boolean },
  id: string,
  edit: PersonEdit
) {
  if (!account.memory) return;
  const [person] = (
    await tx.execute<ManualRow>(sql`select id,name,relation,aliases,profile,state,revision,created_at,updated_at
      from manual_people where user_id=${account.user_id} and id=${id} for update`)
  ).rows;
  if (!person || person.revision !== edit.revision) return;
  let next: ManualRow;
  if (edit.action === 'rename') {
    if (!personLabelAllowed(edit.name)) return;
    next = { ...person, name: edit.name, aliases: person.aliases.filter(alias => alias !== edit.name) };
  } else if (edit.action === 'add_alias') {
    if (!personLabelAllowed(edit.alias)) return;
    next = withAlias(person, edit.alias);
  } else if (edit.action === 'remove_alias') {
    if (!person.aliases.includes(edit.alias)) return;
    next = { ...person, aliases: person.aliases.filter(alias => alias !== edit.alias) };
  } else if (edit.action === 'update_profile') {
    if (edit.profile.favoriteColor === undefined)
      return { id, state: person.state, proposal: record(person), revision: person.revision };
    const color = edit.profile.favoriteColor?.trim();
    if (color && !personProfileAllowed(color)) return;
    next = { ...person, profile: color ? { favoriteColor: color } : null };
  } else return merge(tx, account.user_id, person, edit);
  await tx.execute(
    sql`update manual_people set name=${next.name},aliases=${sql.param(next.aliases)},profile=${next.profile ? JSON.stringify(next.profile) : null},revision=revision+1,updated_at=clock_timestamp() where user_id=${account.user_id} and id=${id}`
  );
  return { id, state: next.state, proposal: record(next), revision: next.revision + 1 };
}

export async function deleteManualPeople(tx: Transaction, user: string, ids?: readonly string[]) {
  if (ids?.length) {
    await tx.execute(
      sql`delete from manual_people where user_id=${user} and id=any(${sql`${`{${ids.join(',')}}`}::uuid[]`})`
    );
  } else {
    await tx.execute(sql`delete from manual_people where user_id=${user}`);
  }
}
