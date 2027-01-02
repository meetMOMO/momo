import { sql } from 'drizzle-orm';
import { asUser, type Database, type Transaction } from './index.js';

export type Job = {
  id: string;
  user_id: string;
  reference: string;
  operation: 'memory' | 'online' | 'external' | 'backup' | 'export' | 'reflect';
  claim_no: number;
  data_version: number;
  consent_version: number;
  // Earlier failed attempts. An extraction gives up on the model after a few and keeps the rule-based proposals.
  attempts?: number;
};
export async function takeJob(db: Database, ttl = 20000, only?: string, admitted?: string[]) {
  // Revocation pauses delivery work. Deletion and external cleanup still need to run.
  const permitted =
    admitted === undefined
      ? sql`true`
      : admitted.length
        ? sql`user_id in (${sql.join(
            admitted.map(id => sql`${id}`),
            sql`, `
          )})`
        : sql`false`;
  const [job] = (
    await db.execute<Job>(sql`
    update outbox set state='processing',claim_no=claim_no+1,lease_until=clock_timestamp()+${ttl}*interval '1 millisecond'
    where id=(select id from outbox where operation<>'backup' and (operation in ('online','external') or (channel_available(case when operation='reflect' then 'replies' else 'text' end) and ${permitted})) and schema_version in (1,2) and ${only ? sql`id=${only}` : sql`true`} and
      ((state='queued' and due_at<=clock_timestamp()) or (state='processing' and lease_until<=clock_timestamp()))
      order by due_at,id limit 1 for update skip locked) returning *`)
  ).rows;
  return job;
}
async function lockCurrent(tx: Transaction, job: Job) {
  await tx.execute(sql`select id from outbox where id=${job.id} for update`);
  return !!(
    await tx.execute(
      sql`select id from outbox where id=${job.id} and state='processing' and claim_no=${job.claim_no} and operation=${job.operation} and reference=${job.reference} and user_id=${job.user_id} and data_version=${job.data_version} and consent_version=${job.consent_version} and lease_until>clock_timestamp()`
    )
  ).rowCount;
}
export function renew(db: Database, job: Job, ttl: number) {
  return db.transaction(async tx => {
    if (!(await lockCurrent(tx, job))) return false;
    return !!(
      await tx.execute(
        sql`update outbox set lease_until=clock_timestamp()+${ttl}*interval '1 millisecond' where id=${job.id} and lease_until>clock_timestamp()`
      )
    ).rowCount;
  });
}
export function failJob(db: Database, job: Job) {
  return db.transaction(async tx => {
    if (!(await lockCurrent(tx, job))) return false;
    return !!(
      await tx.execute(sql`update outbox set state=case when attempts>=4 then 'failed' else 'queued' end,attempts=attempts+1,
      due_at=clock_timestamp()+power(2,attempts)*interval '1 second',lease_until=null,error_code='processing_error'
      where id=${job.id} and lease_until>clock_timestamp()`)
    ).rowCount;
  });
}
export async function replay(db: Database, id: string) {
  return (
    (
      await db.execute(
        sql`update outbox set state='queued',attempts=0,error_code=null,due_at=clock_timestamp() where id=${id} and state='failed' and operation<>'backup'`
      )
    ).rowCount === 1
  );
}
class Expired extends Error {}

export function guardedJob<T>(db: Database, job: Job, work: (tx: Transaction) => Promise<T>) {
  return asUser(db, job.user_id, async tx => {
    const [a] = (
      await tx.execute<{
        memory: boolean;
        memory_version: number;
        data_version: number;
        deleted_at: string | null;
      }>(sql`
      select memory,memory_version,data_version,deleted_at from accounts where user_id=${job.user_id} for update`)
    ).rows;
    if (!a || !(await lockCurrent(tx, job))) return;
    if (job.operation === 'memory' || job.operation === 'export' || job.operation === 'reflect') {
      if (
        a.deleted_at ||
        a.data_version !== job.data_version ||
        !(await tx.execute(sql`select 1 where channel_available(${job.operation === 'reflect' ? 'replies' : 'text'})`))
          .rowCount
      )
        return;
      if (job.operation === 'memory' || job.operation === 'reflect') {
        if (!a.memory || a.memory_version !== job.consent_version) return;
        const source = await tx.execute(
          sql`select 1 from turns where id=${job.reference} and state='committed' and kind='normal' and removed_at is null and memory_version=${a.memory_version}`
        );
        if (!source.rowCount) return;
      }
    } else if (
      !(await tx.execute(sql`select 1 from deletions where id=${job.reference} and user_id=${job.user_id}`)).rowCount
    )
      return;
    return work(tx);
  });
}

export async function finishJob(db: Database, job: Job, work: (tx: Transaction) => Promise<void>, receipt?: string) {
  try {
    return (
      (await guardedJob(db, job, async tx => {
        await work(tx);
        const marked =
          await tx.execute(sql`update outbox set state='done',completed_at=clock_timestamp(),lease_until=null,receipt=${receipt ?? null},error_code=null
        where id=${job.id} and claim_no=${job.claim_no} and state='processing' and lease_until>clock_timestamp()`);
        if (!marked.rowCount) throw new Expired();
        return true;
      })) ?? false
    );
  } catch (e) {
    if (e instanceof Expired) return false;
    throw e;
  }
}

export async function confirmFacts(tx: Transaction, job: Job, at: Date) {
  await tx.execute(sql`update memory_items set state=case when created_at+interval '24 hours'<${at} then 'blocked' else 'confirmed' end,
    decided_at=case when created_at+interval '24 hours'<${at} then null else ${at}::timestamptz end
    where kind='fact' and turn_id=${job.reference} and user_id=${job.user_id} and consent_version=${job.consent_version} and state='pending'`);
}

export async function verifyCleanup(tx: Transaction, job: Job) {
  // People and traits: a whole kind, one item (person:<id>, trait:<id>), a person whose own source went, a trait
  // with no source left, and any evidence row of a removed message. A habit that was confirmed stays (210), also if the
  // user withdrew or replaced it since. Of an account that deleted everything no table below may hold a row, and a
  // complaint no text. An operator may still answer one that was waiting, so a later answer is no leftover.
  const remains = await tx.execute(sql`select 1 from deletions d where d.id=${job.reference} and (
    exists(select 1 from memory_items m where m.source_no<=d.cutoff and (d.fact_key='all'
      or (m.kind='fact' and m.key=d.fact_key) or (m.kind in ('event','told','person','note','correction') and m.source_no=any(d.sources))
      or (m.kind='habit' and m.source_no=any(d.sources) and (m.state not in ('confirmed','withdrawn','superseded') or m.source_no=any(d.extras)))
      or (m.kind='person' and (d.fact_key='people' or d.fact_key='person:'||m.id or d.fact_key='person:'||m.subject_id))
      or (m.kind='note' and (d.fact_key='notes' or d.fact_key='note:'||m.id))
      or (m.kind='trait' and (d.fact_key='traits' or d.fact_key='trait:'||m.id
        or not exists(select 1 from memory_sources s where s.item_id=m.id and not s.source_no=any(d.sources)))))) or
    exists(select 1 from memory_sources s where s.source_no=any(d.sources)) or
    exists(select 1 from turns t where t.source_no<=d.cutoff and (d.fact_key='all' or t.source_no=any(d.sources) or d.fact_key=any(t.used_keys)) and (t.input is not null or t.reply is not null)) or
    (d.fact_key='all' and (
      exists(select user_id from apple_identities union all select user_id from local_credentials
        union all select user_id from registrations union all select user_id from login_sessions
        union all select user_id from devices union all select user_id from relations
        union all select user_id from emotion_changes union all select user_id from manual_people
        union all select user_id from greetings union all select user_id from reply_feedback)
      or exists(select 1 from conversations c where c.client_name is not null or c.login_id is not null)
      or exists(select 1 from complaints c where c.body is not null or (c.answer is not null and c.answered_at<=d.created_at)))) or
    exists(select 1 from exports e where e.data_version<d.version and e.body is not null))`);
  if (remains.rowCount) throw new Error('cleanup_incomplete');
}
