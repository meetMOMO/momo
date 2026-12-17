import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { memoryList, type FactKey } from './memory.js';
import type { Transaction } from './index.js';

export function isLocalUser(user: string) {
  return /^local:[a-z0-9_-]{1,32}$/.test(user);
}

type Scope = FactKey | 'all';
type Account = { user_id: string; source_no: number; data_version: number; memory_version: number; memory: boolean };
export async function consent(tx: Transaction, a: Account, allowed: boolean) {
  if (a.memory === allowed) return;
  await tx.execute(
    sql`update accounts set memory=${allowed},memory_version=memory_version+1 where user_id=${a.user_id}`
  );
  await tx.execute(
    sql`update outbox set state='cancelled',lease_until=null where user_id=${a.user_id} and operation in ('memory','reflect') and state in ('queued','processing','failed')`
  );
  // An undecided proposal from the old consent version can never be confirmed later.
  await tx.execute(
    sql`update memory_candidates set state='blocked',proposal=null where user_id=${a.user_id} and state='proposed'`
  );
  // A revoked, unconfirmed interest keeps no readable label. The row id keeps each one distinct.
  await tx.execute(
    sql`update facts set value=null,state='blocked',item=case when item='' then '' else id::text end where user_id=${a.user_id} and state='pending'`
  );
  await tx.execute(
    sql`update turns set state='cancelled',lease_until=null where user_id=${a.user_id} and state in ('queued','processing','paused') and kind='normal'`
  );
  await tx.execute(sql`update conversations set revision=revision+1 where user_id=${a.user_id}`);
  await tx.execute(sql`update exports set revoked_at=clock_timestamp(),body=null where user_id=${a.user_id}`);
}
// Preview and confirmation use exactly the same list under the account lock. The digest binds
// optional selections and fragment changes, including a reply committed after preview.
const numbers = (ids: number[]) => sql`${`{${ids.join(',')}}`}::integer[]`;
export async function preview(tx: Transaction, a: Account, key: Scope, selected: number[] = []) {
  const fragments = (
    await tx.execute<{
      source_no: number;
      required: boolean;
      input: string;
      reply: string | null;
      state: string;
      used_keys: string[];
    }>(sql`
   select t.source_no,t.input,t.reply,t.state,t.used_keys,
      (${key}='all' or ${key}=any(t.used_keys) or t.state in ('queued','processing','paused') or
       exists(select 1 from facts f where f.fact_key=${key} and (f.turn_id=t.id or f.corrected_by=t.id or f.source_no=any(t.context_sources) or (length(f.value)>0 and
         (strpos(t.input,f.value)>0 or strpos(t.reply,f.value)>0))))) as required
   from turns t where t.state<>'removed' and t.source_no<=${a.source_no} order by t.source_no`)
  ).rows;
  let extras = fragments.filter(f => !f.required && selected.includes(f.source_no)).map(f => f.source_no);
  let sources = fragments.filter(f => f.required || extras.includes(f.source_no)).map(f => f.source_no);
  // A reply that used a confirmed event is derived from that event's source and goes with it.
  const derived = (
    await tx.execute<{ id: string }>(
      sql`select id from memory_candidates where ${key}='all' or source_no=any(${numbers(sources)})`
    )
  ).rows.map(r => `event:${r.id}`);
  for (const f of fragments) if (!f.required && f.used_keys.some(k => derived.includes(k))) f.required = true;
  extras = extras.filter(n => !fragments.find(f => f.source_no === n)!.required);
  sources = fragments.filter(f => f.required || extras.includes(f.source_no)).map(f => f.source_no);
  const turns = sources;
  const facts = await tx.execute(
    sql`select id from facts where (${key}='all' or fact_key=${key} or source_no=any(${numbers(extras)})) order by id`
  );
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
        derived
      ])
    )
    .digest('hex');
  return {
    key,
    cutoff: a.source_no,
    revision,
    turns,
    extras,
    fragments: fragments.map(f => ({ source: f.source_no, required: f.required, snippet: f.input?.slice(0, 80) })),
    facts: facts.rowCount,
    files: files.rowCount
  };
}

export async function erase(tx: Transaction, a: Account, key: Scope, revision: string, selected: number[] = []) {
  const plan = await preview(tx, a, key, selected);
  if (plan.revision !== revision) return;
  const id = crypto.randomUUID();
  const proof = crypto.randomUUID();
  const hash = createHash('sha256').update(proof).digest('hex');
  const full = key === 'all';
  await tx.execute(
    sql`insert into deletions(id,user_id,fact_key,cutoff,version,proof_hash,sources,extras) values(${id},${a.user_id},${key},${a.source_no},${a.data_version + 1},${hash},${numbers(plan.turns)},${numbers(plan.extras)})`
  );
  await tx.execute(sql`update accounts set data_version=data_version+1 where user_id=${a.user_id}`);
  await tx.execute(
    sql`delete from facts where user_id=${a.user_id} and source_no<=${a.source_no} and (${full} or fact_key=${key} or source_no=any(${numbers(plan.extras)}))`
  );
  // A correction is derived from its message. Removing the message removes the corrected fact.
  await tx.execute(
    sql`delete from facts where user_id=${a.user_id} and corrected_by in (select id from turns where user_id=${a.user_id} and source_no=any(${numbers(plan.turns)}))`
  );
  // Proposals and confirmed events or habits derived from a removed source go with it.
  await tx.execute(
    sql`delete from memory_candidates where user_id=${a.user_id} and source_no<=${a.source_no} and (${full} or source_no=any(${numbers(plan.turns)}))`
  );
  // Preserve an independently authorized clause with its precise source, never the mixed original.
  await tx.execute(
    sql`update facts set retained_by=${id} where user_id=${a.user_id} and source_no=any(${numbers(plan.turns)})`
  );
  await tx.execute(
    sql`update turns set input=null,reply=null,state='removed',lease_until=null,removed_at=clock_timestamp(),used_keys='{}',context_sources='{}' where user_id=${a.user_id} and source_no=any(${numbers(plan.turns)})`
  );
  await tx.execute(
    sql`update audio_requests set revoked_at=clock_timestamp() where user_id=${a.user_id} and revoked_at is null and turn_id in (select id from turns where user_id=${a.user_id} and state='removed')`
  );
  await tx.execute(
    sql`update greetings set body=null,hidden_at=clock_timestamp() where user_id=${a.user_id} and hidden_at is null and (${full} or sent_at is null)`
  );
  await tx.execute(
    sql`update conversations set revision=revision+1,revoked_at=case when ${full} then clock_timestamp() else revoked_at end where user_id=${a.user_id}`
  );
  await tx.execute(sql`update exports set revoked_at=clock_timestamp(),body=null where user_id=${a.user_id}`);
  await tx.execute(
    sql`update outbox set state='cancelled',lease_until=null where user_id=${a.user_id} and operation in ('memory','export','reflect') and state<>'done'`
  );
  for (const op of ['online', 'external', 'backup'])
    await tx.execute(sql`insert into outbox(user_id,operation,reference,data_version,consent_version)
    values(${a.user_id},${op},${id},${a.data_version + 1},${a.memory_version})`);
  // Every companion replica is rebuilt after a deletion. A full deletion revokes it for purging.
  if (full)
    await tx.execute(
      sql`update companion_agents set revoked_at=clock_timestamp() where user_id=${a.user_id} and revoked_at is null`
    );
  if (full) {
    await tx.execute(sql`delete from login_sessions where user_id=${a.user_id}`);
    await tx.execute(sql`delete from local_credentials where user_id=${a.user_id}`);
    await tx.execute(sql`delete from relations where user_id=${a.user_id}`);
    await tx.execute(sql`delete from emotion_changes where user_id=${a.user_id}`);
    await tx.execute(
      sql`update accounts set deleted_at=clock_timestamp(),memory=false,reflection=false,events=false,memory_version=memory_version+1,speech=false,speech_version=speech_version+1,greeting=false,greeting_version=greeting_version+1,greeting_start=null,region='unknown',timezone=null,last_input=null,paused_at=null where user_id=${a.user_id}`
    );
  }
  return { id, proof };
}
export async function deletionProgress(tx: Transaction, id: string, proof: string) {
  const hash = createHash('sha256').update(proof).digest('hex');
  const rows = await tx.execute<{ operation: string; state: string; overdue: boolean }>(sql`select o.operation,o.state,
    (o.operation='online' and o.state<>'done' and d.created_at<clock_timestamp()-interval '24 hours') as overdue from deletions d join outbox o on o.reference=d.id
    where d.id=${id} and d.proof_hash=${hash} and o.operation in ('online','external','backup') order by o.operation`);
  if (!rows.rowCount) return;
  return {
    disabled: true,
    stages: rows.rows,
    complete: rows.rows.length === 3 && rows.rows.every(r => r.state === 'done')
  };
}
export async function exportFile(tx: Transaction, a: Account, now: Date) {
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
  const turns =
    await tx.execute(sql`select t.input,t.reply,t.reply_id,t.committed_at,t.context_sources,t.intent from turns t join conversations c on t.conversation_id=c.id
    where t.state='committed' and t.removed_at is null and c.revoked_at is null order by t.source_no`);
  const facts = await memoryList(tx, at);
  // The user's own decisions and pending proposals. A rejected or revoked proposal keeps no content.
  const candidates = (
    await tx.execute(sql`select m.kind,m.state,m.proposal,m.source_no,m.created_at,m.decided_at from memory_candidates m
      join accounts a on a.user_id=m.user_id where a.memory and m.state not in ('rejected','blocked') and m.data_version=a.data_version
      order by m.source_no`)
  ).rows;
  await tx.execute(
    sql`update exports set body=${JSON.stringify({ turns: turns.rows, facts, candidates })}::jsonb where id=${id} and revoked_at is null and expires_at>${at}`
  );
}
