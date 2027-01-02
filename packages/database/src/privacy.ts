import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { exportNotice, exportUnused, type FactKey } from '@meetmomo/momo-core';
import {
  externalServices,
  type AboutMe,
  type DeletionPlan,
  type ExternalService,
  type MemoryFeatures,
  type MemoryScope
} from '@meetmomo/momo-contract';
import { clearComplaintText, complaintRecord } from './complaints.js';
import { exportFeedback } from './feedback.js';
import { exportApple } from './apple.js';
import { exportRegistration } from './registration.js';
import { memoryList } from './memory.js';
import { candidateList } from './candidates.js';
import { noteList, twins } from './notes.js';
import { iso } from './time.js';
import { exportOpenings, withdrawOpenings } from './openings.js';
import { correctedCities, dependents, dropDependents, dropSources, dropUndecided } from './understanding.js';
import type { Transaction } from './index.js';

export function isLocalUser(user: string) {
  return /^local:[a-z0-9_-]{1,32}$/.test(user);
}

type Scope = FactKey | MemoryScope | 'all';
type Named = NonNullable<DeletionPlan['named']>[number];
const scopeKind = { people: 'person', traits: 'trait', notes: 'note' } as const;
const isScope = (key: Scope): key is MemoryScope => key in scopeKind;
type Account = { user_id: string; source_no: number; data_version: number; memory_version: number; memory: boolean };
export async function consent(tx: Transaction, a: Account, allowed: boolean) {
  if (a.memory === allowed) return;
  await tx.execute(
    sql`update accounts set memory=${allowed},memory_version=memory_version+1 where user_id=${a.user_id}`
  );
  // Memory on after skipping the first-run explanation ends the one reminder for good, even if it is turned off again.
  if (allowed)
    await tx.execute(
      sql`update accounts set memory_hint_at=coalesce(memory_hint_at,clock_timestamp()) where user_id=${a.user_id} and onboarding='skipped'`
    );
  await tx.execute(
    sql`update outbox set state='cancelled',lease_until=null where user_id=${a.user_id} and operation in ('memory','reflect') and state in ('queued','processing','failed')`
  );
  // An undecided proposal, or a trait still collecting evidence, from the old consent version never counts later.
  await tx.execute(
    sql`update memory_items set state='blocked',proposal=null where user_id=${a.user_id} and kind<>'fact' and state in ('proposed','collecting')`
  );
  // A revoked, unconfirmed interest keeps no readable label. The row id keeps each one distinct.
  await tx.execute(
    sql`update memory_items set value=null,state='blocked',item=case when item='' then '' else id::text end where user_id=${a.user_id} and kind='fact' and state='pending'`
  );
  await tx.execute(
    sql`update turns set state='cancelled',lease_until=null where user_id=${a.user_id} and state in ('queued','processing','paused') and kind='normal'`
  );
  // A question rests on a saved plan. Turning memory on again does not bring it back (MOMO-US-308).
  if (!allowed) await withdrawOpenings(tx, a.user_id);
  await tx.execute(sql`update conversations set revision=revision+1 where user_id=${a.user_id}`);
  await tx.execute(sql`update exports set revoked_at=clock_timestamp(),body=null where user_id=${a.user_id}`);
}
type FeatureAccount = Pick<Account, 'user_id' | 'memory'> & Record<keyof Required<MemoryFeatures>, boolean>;
// Every switch needs long-term memory (`memory` is the value in force, not necessarily the one `a` was read with).
// Turning one off stops new proposals and drops undecided ones, including evidence a trait was still collecting.
// What the user already confirmed applies until they withdraw it. False means a switch was asked for without memory.
export async function setFeatures(tx: Transaction, a: FeatureAccount, body: MemoryFeatures, memory = a.memory) {
  if (!memory && (body.reflection || body.events || body.people || body.traits)) return false;
  for (const [feature, kind] of [
    ['reflection', 'habit'],
    ['events', 'event'],
    ['people', 'person'],
    ['traits', 'trait']
  ] as const) {
    if (body[feature] === undefined || body[feature] === a[feature]) continue;
    await tx.execute(sql`update accounts set ${sql.raw(feature)}=${body[feature]} where user_id=${a.user_id}`);
    if (!body[feature])
      await tx.execute(
        sql`update memory_items set state='blocked',proposal=null where user_id=${a.user_id} and kind=${kind} and state in ('proposed','collecting')`
      );
    if (feature === 'events' && !body.events) await withdrawOpenings(tx, a.user_id);
  }
  const [after] = (
    await tx.execute<{ reflection: boolean; events: boolean; people: boolean; traits: boolean }>(
      sql`select reflection,events,people,traits from accounts where user_id=${a.user_id}`
    )
  ).rows;
  if (!after!.reflection && !after!.events && !after!.people && !after!.traits)
    await tx.execute(
      sql`update outbox set state='cancelled',lease_until=null where user_id=${a.user_id} and operation='reflect' and state in ('queued','processing','failed')`
    );
  return true;
}
// Preview and confirmation use exactly the same list under the account lock. The digest binds
// optional selections and fragment changes, including a reply committed after preview.
const numbers = (ids: number[]) => sql`${`{${ids.join(',')}}`}::integer[]`;
const texts = (values: string[]) => sql`${`{${values.map(v => JSON.stringify(v)).join(',')}}`}::text[]`;
const uuids = (ids: string[]) => sql`${`{${ids.join(',')}}`}::uuid[]`;
// The people or traits a scoped deletion targets: the whole kind, or one item with the changes that refer to it.
async function scoped(tx: Transaction, key: Scope, item?: string) {
  if (!isScope(key))
    return { ids: [] as string[], sources: [] as number[], keys: [] as string[], names: [] as string[] };
  const kind = scopeKind[key];
  const rows = (
    await tx.execute<{
      id: string;
      source_no: number;
      name: string | null;
      subject_id: string | null;
    }>(sql`select id,source_no,coalesce(proposal->>'name',value) as name,subject_id from memory_items
      where kind=${kind} and (${item ?? null}::uuid is null or id=${item ?? null}::uuid or subject_id=${item ?? null}::uuid)`)
  ).rows;
  const manualRows =
    key === 'people'
      ? (
          await tx.execute<{ id: string; name: string | null }>(
            sql`select id,name from manual_people where state in ('confirmed','ended')
              and (${item ?? null}::uuid is null or id=${item ?? null}::uuid)`
          )
        ).rows.map(r => ({ id: r.id, source_no: 0, name: r.name, subject_id: null }))
      : [];
  const allRows = [...rows, ...manualRows];
  if (item && !allRows.some(r => r.id === item && !r.subject_id)) return;
  const ids = allRows.map(r => r.id);
  const sources = (
    await tx.execute<{ source_no: number }>(
      sql`select distinct source_no from memory_sources where item_id=any(${sql`${`{${ids.join(',')}}`}::uuid[]`})
        union select source_no from memory_items where kind='correction' and state='confirmed' and subject_id=any(${sql`${`{${ids.join(',')}}`}::uuid[]`})`
    )
  ).rows.map(r => r.source_no);
  // What a note says is often there as a plan as well, from a message of its own. The user wants both gone.
  const same = item && kind === 'note' ? await twins(tx, [item]) : [];
  return {
    ids,
    sources: [...new Set([...rows.map(r => r.source_no), ...sources, ...same.flatMap(twin => twin.sources)])],
    keys: allRows.filter(r => !r.subject_id).map(r => `${kind}:${r.id}`),
    // A person's own name in a later message is a trace of them. A shared alias such as 我姐 is not. The words of a note
    // are a trace of it.
    names: allRows.flatMap(r => (r.name && [...r.name].length >= 2 && !r.subject_id ? [r.name] : []))
  };
}
export async function preview(
  tx: Transaction,
  a: Account,
  key: Scope,
  selected: number[] = [],
  item?: string,
  at = new Date()
) {
  if (item && !isScope(key)) return;
  // Reading and emptying years of messages takes longer than a statement may otherwise, and ends the same way every time.
  // It holds for the rest of the transaction, so for the deletion too.
  await tx.execute(sql`set local statement_timeout='20s'`);
  const target = await scoped(tx, key, item);
  if (!target) return;
  const fragments = (
    await tx.execute<{
      source_no: number;
      required: boolean;
      input: string;
      reply: string | null;
      state: string;
      used_keys: string[];
      context_sources: number[];
    }>(sql`
   select t.source_no,t.input,t.reply,t.state,t.used_keys,t.context_sources,
      (${key}='all' or ${key}=any(t.used_keys) or t.state in ('queued','processing','paused') or
       exists(select 1 from memory_items f where f.kind='fact' and f.key=${key} and (f.turn_id=t.id or f.corrected_by=t.id or f.source_no=any(t.context_sources) or (length(f.value)>0 and
         not (f.key='color' and exists (select 1 from unnest(t.used_keys) k where k like 'companion-color:%')) and
         (strpos(t.input,f.value)>0 or strpos(t.reply,f.value)>0)))) or
       t.source_no=any(${numbers(target.sources)}) or t.used_keys && ${texts(target.keys)} or
       exists(select 1 from unnest(${texts(target.names)}) n where strpos(t.input,n)>0 or strpos(t.reply,n)>0)) as required
   from turns t where t.state<>'removed' and t.source_no<=${a.source_no} order by t.source_no`)
  ).rows;
  const extras = fragments.filter(f => !f.required && selected.includes(f.source_no)).map(f => f.source_no);
  let sources = fragments.filter(f => f.required || extras.includes(f.source_no)).map(f => f.source_no);
  const cities = key === 'city' || key === 'all' ? [] : await correctedCities(tx, a.user_id, sources);
  if (cities.length) {
    const revised = new Set(cities);
    for (const row of fragments) {
      if (
        row.used_keys.includes('city') &&
        !revised.has(row.source_no) &&
        row.context_sources.some(n => revised.has(n))
      )
        row.required = true;
    }
    sources = fragments.filter(f => f.required || extras.includes(f.source_no)).map(f => f.source_no);
  }
  // A reply that used a confirmed event or person is derived from its source and goes with it. So does one that
  // used a trait every remaining source of which goes.
  const resting = await dependents(tx, a.user_id, sources);
  const derived = [
    ...(
      await tx.execute<{ key: string }>(
        sql`select kind||':'||id as key from memory_items where kind in ('event','person','trait','note') and (${key}='all'
          or (kind='trait' and not exists(select 1 from memory_sources s where s.item_id=memory_items.id and not s.source_no=any(${numbers(sources)}))))`
      )
    ).rows.map(r => r.key),
    ...resting.map(({ id, kind }) => `${kind}:${id}`),
    ...target.keys
  ];
  const linked = new Set(sources.map(source => `companion-color:${source}`));
  for (const f of fragments)
    if (!f.required && f.used_keys.some(k => derived.includes(k) || linked.has(k))) f.required = true;
  sources = fragments.filter(f => f.required || extras.includes(f.source_no)).map(f => f.source_no);
  const turns = sources;
  const going = await dependents(tx, a.user_id, sources);
  const notesResting = going.flatMap(({ id, kind }) => (kind === 'note' ? [id] : []));
  // A fact goes with its kind, with a message picked by hand, and with one that corrected it, even if it was corrected
  // again since.
  const facts = await tx.execute<{ id: string }>(
    sql`select id from memory_items m where (kind='fact' and (${key}='all' or key=${key} or source_no=any(${numbers(extras)})
      or corrected_by in (select id from turns where source_no=any(${numbers(sources)}))
      or (key='city' and exists(select 1 from memory_sources s where s.item_id=m.id and s.source_no=any(${numbers(sources)})))))
      or (kind='note' and (${key}='all' or id=any(${uuids([...target.ids, ...notesResting])}))) order by id`
  );
  // What goes, as the memory page calls it, so that the question can say it: what was asked for first. These are the lists
  // `erase` deletes by. The page shows no value of a fact that waited too long or was never true, so none is said here.
  const named = (
    await tx.execute<{
      kind: Named['kind'];
      name: string | null;
      date: string | null;
      state: Named['state'] | null;
    }>(sql`
      select distinct key=${key} as asked,key as kind,coalesce(value,item) as name,null as date,null as state from memory_items
        where kind='fact' and id=any(${uuids(facts.rows.map(({ id }) => id))}) and coalesce(value,item)<>'' and state<>'blocked'
          and not (state='pending' and created_at<${at}::timestamptz-interval '24 hours') and not (value is null and retracted is not null)
      union all select id=any(${uuids(target.ids)}),kind,
          case kind when 'note' then value when 'event' then proposal->>'title' when 'trait' then proposal->>'value'
            when 'person' then coalesce(proposal->>'name',proposal->'aliases'->>0) end,
          case kind when 'event' then proposal->>'date' end,
          case when state in ('ended','superseded','withdrawn') then state end
        from memory_items m where subject_id is null and ((kind in ('event','habit') and state in ('confirmed','ended','superseded','withdrawn','held'))
            or (kind='person' and state in ('confirmed','ended')) or (kind='trait' and state='confirmed') or kind='note')
          and (${key}='all' or id=any(${uuids([...target.ids, ...going.map(({ id }) => id)])}) or (kind='trait'
            and not exists(select 1 from memory_sources s where s.item_id=m.id and not s.source_no=any(${numbers(sources)})))
            or (kind='habit' and source_no=any(${numbers(sources)}) and (state<>'confirmed' or source_no=any(${numbers(extras)}))))
      union all select id=any(${uuids(target.ids)}),'person',name,null,case state when 'ended' then state end from manual_people
        where state in ('confirmed','ended') and (${key}='all' or id=any(${uuids(target.ids)}))
      order by asked desc,kind,date,name`)
  ).rows.map(({ kind, name, date, state }): Named => ({
    kind,
    name,
    ...(date ? { date } : {}),
    ...(state ? { state } : {})
  }));
  // Where it was said or corrected. Any other message goes because it mentions or used it, and the question explains that.
  const said = new Set([
    ...target.sources,
    ...(
      await tx.execute<{ source_no: number }>(sql`select source_no from memory_items where kind='fact' and key=${key}
        union select t.source_no from memory_items f join turns t on t.id=f.corrected_by where f.kind='fact' and f.key=${key}`)
    ).rows.map(r => r.source_no)
  ]);
  const files = await tx.execute(sql`select id from exports where revoked_at is null order by id`);
  const revision = createHash('sha256')
    .update(
      JSON.stringify([
        a.user_id,
        key,
        a.source_no,
        a.data_version,
        a.memory_version,
        fragments,
        extras,
        facts.rows,
        files.rows,
        derived,
        target,
        named
      ])
    )
    .digest('hex');
  return {
    key,
    ...(item ? { item } : {}),
    items: target.ids,
    cutoff: a.source_no,
    revision,
    turns,
    extras,
    fragments: fragments.map(f => ({ source: f.source_no, required: f.required, snippet: f.input?.slice(0, 80) })),
    facts: facts.rowCount,
    files: files.rowCount,
    named,
    others: key !== 'all' && turns.some(n => !said.has(n) && !extras.includes(n))
  };
}

export async function erase(
  tx: Transaction,
  a: Account,
  key: Scope,
  revision: string,
  selected: number[] = [],
  item?: string,
  at = new Date()
) {
  const plan = await preview(tx, a, key, selected, item, at);
  if (!plan || plan.revision !== revision) return;
  const id = crypto.randomUUID();
  const proof = crypto.randomUUID();
  const hash = createHash('sha256').update(proof).digest('hex');
  const full = key === 'all';
  // One person or trait is recorded as person:<id> or trait:<id>, so the cleanup check and a restore find it.
  const recorded = item && isScope(key) ? `${scopeKind[key]}:${item}` : key;
  await tx.execute(
    sql`insert into deletions(id,user_id,fact_key,cutoff,version,proof_hash,sources,extras) values(${id},${a.user_id},${recorded},${a.source_no},${a.data_version + 1},${hash},${numbers(plan.turns)},${numbers(plan.extras)})`
  );
  await tx.execute(sql`update accounts set data_version=data_version+1 where user_id=${a.user_id}`);
  await dropDependents(tx, a.user_id, plan.turns);
  // One deletion for every kind of memory. Facts of the chosen key (or selected extras) go; proposals and
  // confirmed events go with any removed source. A confirmed habit is one fixed sentence without content, so it stays
  // when its message goes only because the chat had just used what is forgotten here (210). A correction is derived from its message, so
  // removing the message removes the fact it corrected.
  await tx.execute(
    sql`delete from memory_items where user_id=${a.user_id} and ((source_no<=${a.source_no} and (${full}
      or (kind='fact' and (key=${key} or source_no=any(${numbers(plan.extras)})))
      or (kind in ('event','told','note') and source_no=any(${numbers(plan.turns)}))
      or (kind='habit' and source_no=any(${numbers(plan.turns)}) and (state<>'confirmed' or source_no=any(${numbers(plan.extras)})))))
      or corrected_by in (select id from turns where user_id=${a.user_id} and source_no=any(${numbers(plan.turns)})))`
  );
  // The chosen people or traits, then whatever other people and traits rested on the removed messages.
  if (plan.items.length)
    await tx.execute(
      sql`delete from memory_items where user_id=${a.user_id} and id=any(${sql`${`{${plan.items.join(',')}}`}::uuid[]`})`
    );
  if (full || key === 'people') {
    if (full) await tx.execute(sql`delete from manual_people where user_id=${a.user_id}`);
    else if (plan.items.length)
      await tx.execute(
        sql`delete from manual_people where user_id=${a.user_id} and id=any(${sql`${`{${plan.items.join(',')}}`}::uuid[]`})`
      );
  }
  await dropSources(tx, a.user_id, plan.turns);
  await dropUndecided(tx, a.user_id);
  if (full) await clearComplaintText(tx, a.user_id);
  if (!full && plan.turns.length)
    await tx.execute(sql`update relations set agent_profile=agent_profile-'companionFavoriteColor'-'companionFavoriteColorSource',agent_version=agent_version+1
      where user_id=${a.user_id} and (agent_profile->>'companionFavoriteColorSource')::int=any(${numbers(plan.turns)})`);
  // Preserve an independently authorized clause with its precise source, never the mixed original.
  await tx.execute(
    sql`update memory_items set retained_by=${id} where user_id=${a.user_id} and kind in ('fact','habit') and source_no=any(${numbers(plan.turns)})`
  );
  await tx.execute(
    sql`update turns set input=null,reply=null,state='removed',lease_until=null,removed_at=clock_timestamp(),used_keys='{}',context_sources='{}' where user_id=${a.user_id} and source_no=any(${numbers(plan.turns)})`
  );
  await tx.execute(
    sql`update audio_requests set revoked_at=clock_timestamp() where user_id=${a.user_id} and revoked_at is null and turn_id in (select id from turns where user_id=${a.user_id} and state='removed')`
  );
  // A question whose plan is gone finds no words any more. One that was about to appear goes whatever is deleted.
  await tx.execute(
    sql`update greetings set body=null,hidden_at=clock_timestamp(),result=case when sent_at is null then 'changed' else 'withdrawn' end
      where user_id=${a.user_id} and hidden_at is null and (sent_at is null or item_id is null)`
  );
  await tx.execute(
    sql`update conversations set revision=revision+1,revoked_at=case when ${full} then clock_timestamp() else revoked_at end where user_id=${a.user_id}`
  );
  // What the user called the phone or the device is theirs too.
  if (full)
    await tx.execute(
      sql`update conversations set login_id=null,client=null,client_name=null where user_id=${a.user_id}`
    );
  await tx.execute(sql`update exports set revoked_at=clock_timestamp(),body=null where user_id=${a.user_id}`);
  await tx.execute(
    sql`update outbox set state='cancelled',lease_until=null where user_id=${a.user_id} and operation in ('memory','export','reflect') and state<>'done'`
  );
  for (const op of ['online', 'external', 'backup'])
    await tx.execute(sql`insert into outbox(user_id,operation,reference,data_version,consent_version)
    values(${a.user_id},${op},${id},${a.data_version + 1},${a.memory_version})`);
  // What is not emptied or deleted here stays for good, except what Momo asked first, which a trigger on `deleted_at`
  // takes along (0040). The same list stands in recovery.ts for a backup that comes back, and what may be left is written
  // down in apps/admin-api/tests/erase.operator.ts with the reasons.
  if (full) {
    await tx.execute(sql`delete from login_sessions where user_id=${a.user_id}`);
    await tx.execute(sql`delete from local_credentials where user_id=${a.user_id}`);
    await tx.execute(sql`delete from apple_identities where user_id=${a.user_id}`);
    await tx.execute(sql`delete from registrations where user_id=${a.user_id}`);
    await tx.execute(sql`delete from relations where user_id=${a.user_id}`);
    await tx.execute(sql`delete from emotion_changes where user_id=${a.user_id}`);
    await tx.execute(
      sql`update accounts set deleted_at=clock_timestamp(),memory=false,reflection=false,events=false,people=false,traits=false,memory_version=memory_version+1,speech=false,speech_target=null,speech_version=speech_version+1,greeting=false,greeting_version=greeting_version+1,greeting_start=null,greeting_quieted_at=null,region='unknown',timezone=null,last_input=null,paused_at=null,minor_at=null,suspended_at=null,onboarding=null,onboarding_at=null,memory_hint_at=null where user_id=${a.user_id}`
    );
  }
  return { id, proof };
}
// Outside services that were sent this account's chat content, read from the budget ledger, which outlives the text
// (MOMO-US-408). A cancelled attempt was never sent. Copies there follow the service's own rules.
export async function sentTo(tx: Transaction, user: string) {
  const { rows } = await tx.execute<{
    service: ExternalService;
  }>(sql`select distinct split_part(version,'/',1) as service
    from call_attempts where user_id=${user} and purpose in ('screen','generation','review','speech','transcription') and outcome<>'cancelled'
      and split_part(version,'/',1) in (${sql.join(
        externalServices.map(service => sql`${service}`),
        sql`,`
      )}) order by service`);
  return rows.map(row => row.service);
}
export async function deletionProgress(tx: Transaction, user: string, id: string, proof: string) {
  const hash = createHash('sha256').update(proof).digest('hex');
  const rows = await tx.execute<{
    operation: 'online' | 'external' | 'backup';
    state: string;
    overdue: boolean;
  }>(sql`select o.operation,o.state,
    (o.operation='online' and o.state<>'done' and d.created_at<clock_timestamp()-interval '24 hours') as overdue from deletions d join outbox o on o.reference=d.id
    where d.id=${id} and d.proof_hash=${hash} and o.operation in ('online','external','backup') order by o.operation`);
  if (!rows.rowCount) return;
  const retained = await sentTo(tx, user);
  return {
    disabled: true as const,
    stages: rows.rows,
    complete: rows.rows.length === 3 && rows.rows.every(r => r.state === 'done'),
    ...(retained.length ? { retained } : {})
  };
}
// One live file per account (MOMO-US-103). One that is still being made is handed out again: the worker reads the data
// when its turn comes, so whatever changed since is in it. A job that gave up is not waited for.
export async function exportFile(tx: Transaction, a: Account, now: Date) {
  const waiting = (
    await tx.execute<{ id: string; expires: Date }>(sql`select e.id,e.expires_at as expires from exports e
      join outbox o on o.operation='export' and o.reference=e.id and o.state in ('queued','processing')
      where e.revoked_at is null and e.body is null and e.expires_at>${now} and e.data_version=${a.data_version}`)
  ).rows[0];
  if (waiting) return { id: waiting.id, expires: new Date(waiting.expires) };
  await tx.execute(
    sql`update exports set revoked_at=clock_timestamp(),body=null where user_id=${a.user_id} and revoked_at is null`
  );
  const id = crypto.randomUUID();
  const expires = new Date(now.getTime() + 86400000);
  await tx.execute(
    sql`insert into exports(id,user_id,data_version,expires_at) values (${id},${a.user_id},${a.data_version},${expires})`
  );
  await tx.execute(
    sql`insert into outbox(user_id,operation,reference,data_version,consent_version) values(${a.user_id},'export',${id},${a.data_version},${a.memory_version})`
  );
  return { id, expires };
}
export async function buildExport(tx: Transaction, id: string, at: Date) {
  // Also what got no reply, because it was stopped or still waits for one: that is stored as well. Only what was said about
  // Momo's own colour before it changed is left out (MOMO-US-010).
  const turns = await tx.execute<{ state: string; received_at: string; input: string } & Record<string, unknown>>(
    sql`select t.state,t.received_at,t.input,t.reply,t.reply_id,t.committed_at,t.context_sources,t.intent from turns t join conversations c on t.conversation_id=c.id
    where t.state<>'removed' and t.removed_at is null and c.revoked_at is null
    and not ('companion-color:retired'=any(t.used_keys)) order by t.source_no`
  );
  // Whatever is stored is theirs, also while long-term memory is off and nothing uses it (MOMO-US-103). `switches` says so.
  const facts = await memoryList(tx, at, true);
  // The user's own decisions, and what waits for one: plans, habits, what a device heard and corrections. A rejected
  // proposal keeps no content, and a deletion drops what waits. What was decided stays until its own deletion, also when it
  // was withdrawn or ended, as on the memory page. People and traits are exported as the user sees them in “About me”:
  // confirmed items only, never a pending proposal or evidence still being collected (MOMO-US-111 AC5).
  const candidates = (
    await tx.execute(sql`select m.kind,case when m.state='collecting' then 'proposed' else m.state end as state,m.proposal-'revision' as proposal,
      m.source_no,m.created_at,m.decided_at from memory_items m join accounts a on a.user_id=m.user_id
      where (m.kind in ('event','habit','told') and m.state not in ('rejected','blocked') or m.kind='correction' and m.state='collecting')
        and (m.state not in ('proposed','collecting') or m.data_version=a.data_version)
      order by m.source_no`)
  ).rows;
  const about = await aboutMe(tx, at, true);
  // What they asked to have remembered (MOMO-US-115), as the memory page shows it.
  const notes = await noteList(tx, true);
  // The user's own filings (MOMO-US-013). The same view the complaints page shows, text included while it is kept.
  const complaints = (
    await tx.execute(
      sql`select 'form' as source,id,kind,category,state,body,created_at,due_at,answer,answered_at from complaints order by created_at,id`
    )
  ).rows.map(row => complaintRecord(row as Parameters<typeof complaintRecord>[0]));
  // The user's own feedback on replies they still have (MOMO-US-012). It names the reply by its id and holds no reply text.
  const feedback = await exportFeedback(tx);
  // What they told us to open the account, and what they agreed to (MOMO-US-404).
  const registration = await exportRegistration(tx);
  // Since when it opens with Apple (MOMO-US-615). Apple's number for this person means nothing to them, so it stays here.
  const apple = await exportApple(tx);
  // Whether the replies stopped because of what they said about their age (MOMO-US-013), or an operator stopped them
  // (MOMO-US-510).
  const [account] = (
    await tx.execute<{
      minor_at: string | null;
      suspended_at: string | null;
      memory: boolean;
      switches: Parameters<typeof exportUnused>[0];
    }>(
      sql`select minor_at,suspended_at,memory,jsonb_build_object('memory',memory,'reflection',reflection,'events',events,'people',people,'traits',traits) as switches
        from accounts limit 1`
    )
  ).rows;
  const notice = account && exportUnused(account.switches);
  const switches = { ...account?.switches, ...(notice ? { notice } : {}) };
  // What Momo asked first (MOMO-US-308), as long as the plan is still there.
  const openings = await exportOpenings(tx, !!account?.memory);
  const since = (reason: string, at: string) => ({ reason, since: new Date(at).toISOString() });
  const stopped = account?.minor_at
    ? since('minor', account.minor_at)
    : account?.suspended_at
      ? since('suspended', account.suspended_at)
      : null;
  const agent = await exportAgent(tx);
  const logins = await exportLogins(tx, at);
  // Every reply says on its own that an AI wrote it, so a reply copied out of the file keeps the mark (013 AC2).
  const marked = turns.rows.map(({ state, received_at, ...turn }) =>
    state === 'committed'
      ? { ...turn, reply_ai_generated: true }
      : { input: turn.input, received_at, state: state === 'cancelled' ? 'cancelled' : 'waiting' }
  );
  await tx.execute(
    sql`update exports set body=${JSON.stringify({ ai_generated: exportNotice, switches, turns: marked, openings, facts, notes, candidates, about, agent, logins, complaints, feedback, registration, apple, stopped })}::jsonb where id=${id} and revoked_at is null and expires_at>${at}`
  );
}

// What they wrote in the settings of their Momo, and the colour it took over from a chat. Null when they wrote nothing.
async function exportAgent(tx: Transaction) {
  const [row] = (
    await tx.execute<{ agent: Record<string, unknown> | null }>(
      sql`select case when agent_profile is not null then jsonb_strip_nulls(jsonb_build_object('name',agent_profile->'name',
        'description',agent_profile->'description','style',agent_profile->'style','voice',agent_profile->'voice',
        'favorite_color',agent_profile->'favoriteColor','favorite_color_from_chat',agent_profile->'companionFavoriteColor')) end as agent
        from relations limit 1`
    )
  ).rows;
  return row?.agent ?? null;
}
// What they call the phones, pages and devices that are logged in, and the names that conversations still have from
// before. Nothing here identifies a login, so the file opens no door.
async function exportLogins(tx: Transaction, at: Date) {
  const { rows } = await tx.execute<{
    client: string;
    name: string | null;
    current: boolean;
    created_at: string | null;
    last_used: string | null;
  }>(sql`select client,name,true as current,created_at,last_used from login_sessions where expires>${at}
    union all select distinct c.client,c.client_name,false,null::timestamptz,null::timestamptz from conversations c
      where c.client_name is not null and not exists(select 1 from login_sessions l where l.expires>${at} and l.client=c.client and l.name=c.client_name)
    order by current desc,created_at,client,name`);
  return rows.map(row => ({ ...row, created_at: iso(row.created_at), last_used: iso(row.last_used) }));
}

// “About me” (MOMO-US-111 AC5): everything confirmed, by category, each with its sources. The page and the export
// read this one view, so they always agree while long-term memory is on. It stores nothing of its own. `stored`: also
// while it is off, for the export.
export async function aboutMe(tx: Transaction, at: Date, stored = false): Promise<AboutMe> {
  const [account] = (
    await tx.execute<{
      memory: boolean;
      memory_version: number;
      data_version: number;
      timezone: string | null;
      user_id: string;
    }>(sql`select user_id,memory,memory_version,data_version,timezone from accounts limit 1`)
  ).rows;
  if (!account || !(account.memory || stored)) return { facts: [], events: [], habits: [], people: [], traits: [] };
  const facts = (await memoryList(tx, at, stored))
    .filter(f => f.active && f.state === 'confirmed')
    .map(f => ({ key: f.fact_key, value: f.value, sources: [f.source_no] }));
  const items = (await candidateList(tx, { ...account, memory: true }, at)).filter(
    c => c.state === 'confirmed' || (c.kind === 'person' && c.state === 'ended')
  );
  // The proposal of each kind was written with that kind, so the cast only names what the row already holds.
  const pick = <P>(kind: string) =>
    items
      .filter(c => c.kind === kind)
      .map(c => ({
        id: c.id,
        state: c.state,
        proposal: c.proposal as P | null,
        sources: c.sources ?? [c.source_no],
        ...(c.uncertain ? { uncertain: true } : {})
      }));
  return {
    facts,
    events: pick('event'),
    habits: pick('habit'),
    people: pick('person'),
    traits: pick('trait')
  } as AboutMe;
}
