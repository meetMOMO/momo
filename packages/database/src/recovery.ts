import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Database, Transaction } from './index.js';
import { dropDependents, dropSources, dropUndecided, leaveHistory, removeConversationMemory } from './understanding.js';

export type Anchor = { seq: number; digest: string };
export type Entry = Anchor & { record: string };
// `trusted` is supplied by the independent head store, never derived from the archive being verified.
export function checkRegister(base: Anchor, trusted: Anchor, entries: Entry[]) {
  if (!base || !trusted || !Array.isArray(entries) || !Number.isSafeInteger(trusted.seq) || trusted.seq < base.seq)
    throw Error('missing register');
  let seq = 0,
    digest = 'genesis';
  // An entry from before 0040 held the colours the user wrote. They were taken out and its digest was left, because the
  // next entry, the backups and the copies elsewhere stand on it. So it no longer fits. A later entry that does fit says
  // what the digest of each of these is now. Any other entry that does not fit was changed by somebody.
  const unfit = new Map<number, string>();
  for (const entry of entries) {
    if (entry.seq !== ++seq) throw Error('register gap');
    const own = createHash('sha256').update(`${digest}:${seq}:${entry.record}`).digest('hex');
    if (own !== entry.digest) unfit.set(seq, own);
    else {
      const { op, data } = JSON.parse(entry.record);
      if (op === 'cleaned')
        for (const [at, now] of Object.entries(data)) if (unfit.get(Number(at)) === now) unfit.delete(Number(at));
    }
    digest = entry.digest;
    if (base.seq === seq && base.digest !== digest) throw Error('wrong snapshot');
  }
  if (unfit.size) throw Error('corrupt register');
  if ((base.seq === 0 && base.digest !== 'genesis') || trusted.seq !== seq || trusted.digest !== digest)
    throw Error('unverified tail');
  return entries.slice(base.seq);
}
// Something a backup may still have as it was before. The register never says what is right, only what became of it
// (MOMO-US-119). An entry from before `state` was added means `gone`.
async function replayCorrected(
  tx: Transaction,
  {
    user_id: user,
    item,
    state = 'gone',
    revision
  }: { user_id: string; item: string; state?: string; revision?: number }
) {
  if (state === 'held')
    // Out of use, for the user to decide about. The words may be older than those put on hold, and then it stays so.
    await tx.execute(sql`update memory_items set state='held',revision=case when revision=${revision}::int-1 then ${revision}::int else revision end
      where user_id=${user} and id=${item} and kind in ('event','note') and state in ('confirmed','kept')`);
  else if (state === 'used')
    await tx.execute(sql`update memory_items set state=case kind when 'note' then 'kept' else 'confirmed' end,revision=${revision}::int
      where user_id=${user} and id=${item} and state='held' and revision=${revision}::int-1`);
  else if (state === 'gone') {
    // It was wrong, and the right one is in no backup, so it goes instead of coming back as true.
    await leaveHistory(tx, user, item);
    await tx.execute(
      sql`delete from memory_items where user_id=${user} and id=${item} and kind in ('event','person','note')`
    );
    // A fact keeps its row without a value, as when it is corrected: the wrong word keeps the messages that say it out of
    // what the model is given. The correction itself is not in the backup, so the last such message stands for it.
    await tx.execute(sql`insert into memory_sources(user_id,item_id,turn_id,source_no)
      select f.user_id,f.id,c.id,c.source_no from memory_items f join turns c on c.id=f.corrected_by and c.user_id=f.user_id
      where f.user_id=${user} and f.id=${item} and f.kind='fact' and f.key='city' on conflict (item_id,turn_id) do nothing`);
    await tx.execute(sql`update memory_items f set retracted=f.value,value=null,state='ended',corrected_by=coalesce((
        select t.id from turns t where t.user_id=f.user_id and t.state='committed' and (strpos(t.input,f.value)>0 or strpos(t.reply,f.value)>0)
        order by t.source_no desc limit 1),f.turn_id)
      where f.user_id=${user} and f.id=${item} and f.kind='fact' and f.value is not null`);
  } else throw Error('unsupported change');
}
// Operator only, on an isolated database. A failure rolls back the entire replay, including trigger state.
export async function restoreChanges(db: Database, trusted: Anchor, entries: Entry[]) {
  await db.transaction(async tx => {
    const {
      rows: [guard]
    } = await tx.execute<{ isolated: boolean }>(sql`select current_database() like 'momo_restore_%'
    and not has_database_privilege('momo_api',current_database(),'connect') and not has_database_privilege('momo_worker',current_database(),'connect')
    and not exists(select 1 from pg_roles where rolname='momo_console' and has_database_privilege(oid,current_database(),'connect'))
    and not exists(select 1 from pg_stat_activity where datname=current_database() and pid<>pg_backend_pid() and backend_type='client backend') as isolated`);
    if (!guard?.isolated) throw Error('restore must be isolated');
    const base = (await tx.execute<Anchor>(sql`select seq::int,digest from recovery.head for update`)).rows[0];
    if (!base) throw Error('missing restore checkpoint');
    const changes = checkRegister(base, trusted, entries);
    await tx.execute(sql`alter table accounts disable trigger record_access`);
    await tx.execute(sql`alter table conversations disable trigger record_revoke`);
    await tx.execute(sql`alter table deletions disable trigger record_erasure`);
    await tx.execute(sql`alter table relations disable trigger record_agent_color`);
    await tx.execute(sql`alter table accounts disable trigger record_disabled`);
    await tx.execute(sql`alter table accounts disable trigger record_minor`);
    await tx.execute(sql`alter table accounts disable trigger record_suspended`);
    await tx.execute(sql`alter table local_credentials disable trigger record_credential`);
    await tx.execute(sql`alter table registrations disable trigger record_contact`);
    await tx.execute(sql`alter table memory_items disable trigger record_corrected`);
    await tx.execute(sql`alter table memory_items disable trigger record_dropped`);
    // The register as it was checked, in place of what the backup had of it.
    await tx.execute(sql`delete from recovery.journal`);
    await tx.execute(sql`insert into recovery.journal(seq,record,digest)
      select seq,record,digest from jsonb_to_recordset(${JSON.stringify(entries)}::jsonb) as e(seq bigint,record text,digest text)`);
    for (const entry of changes) {
      const { op, data: d } = JSON.parse(entry.record);
      if (op === 'cleaned') continue;
      const user = d.user_id;
      if (
        !user ||
        ![
          'erase',
          'revoke',
          'access',
          'agent-color',
          'credential',
          'contact',
          'disabled',
          'suspended',
          'minor',
          'corrected'
        ].includes(op)
      )
        throw Error('unsupported change');
      // When it was opened is not in the register, so that stays unknown.
      await tx.execute(sql`insert into accounts(user_id,created_at) values(${user},null) on conflict do nothing`);
      await tx.execute(sql`update exports set revoked_at=now(),body=null where user_id=${user}`);
      await tx.execute(sql`update audio_requests set revoked_at=now() where user_id=${user}`);
      await tx.execute(
        sql`update greetings set hidden_at=now(),body=null,result=coalesce(result,'withdrawn') where user_id=${user} and hidden_at is null`
      );
      await tx.execute(
        sql`update outbox set state='cancelled',lease_until=null where user_id=${user} and operation in ('export','memory') and state<>'done'`
      );
      await tx.execute(
        sql`update turns set state='cancelled',lease_until=null where user_id=${user} and state in ('queued','processing','paused')`
      );
      if (op === 'access') {
        await tx.execute(sql`update accounts set memory=${d.memory},memory_version=${d.memory_version},paused_at=${d.paused_at},
      speech=${d.speech},speech_target=${d.speech_target ?? null},speech_version=${d.speech_version},greeting=${d.greeting},greeting_version=${d.greeting_version},
      greeting_start=now() where user_id=${user} and deleted_at is null`);
        await tx.execute(
          sql`update memory_items set state='blocked',value=null where user_id=${user} and kind='fact' and state='pending' and consent_version<>${d.memory_version}`
        );
      } else if (op === 'corrected') {
        await replayCorrected(tx, d);
      } else if (op === 'disabled') {
        await tx.execute(sql`update accounts set disabled_at=${d.disabled_at} where user_id=${user}`);
      } else if (op === 'suspended') {
        await tx.execute(
          sql`update accounts set suspended_at=${d.suspended_at} where user_id=${user} and deleted_at is null`
        );
      } else if (op === 'minor') {
        await tx.execute(sql`update accounts set minor_at=${d.minor_at} where user_id=${user} and deleted_at is null`);
      } else if (op === 'credential') {
        // The backup may hold an older password or recovery code. The newer one is not in the register, so neither
        // works any more: the account needs its recovery code or a temporary password (MOMO-US-502, 509).
        await tx.execute(sql`update local_credentials set version=${d.version},temporary=null,
          verifier=repeat(md5(gen_random_uuid()::text||gen_random_uuid()::text),4) where user_id=${user} and version<${d.version}`);
        await tx.execute(sql`update local_credentials set recovery_version=${d.recovery_version},recovery_salt=null,recovery_verifier=null
          where user_id=${user} and recovery_version<${d.recovery_version}`);
      } else if (op === 'contact') {
        // The one in the backup was replaced later, and by whom is not in the register, so the person is asked to look
        // at it (MOMO-US-404).
        await tx.execute(
          sql`update registrations set contact_check=true where user_id=${user} and contact_name is not null`
        );
      } else if (op === 'revoke') {
        await tx.execute(
          sql`update conversations set revoked_at=now(),login_id=null,client=null,client_name=null where user_id=${user} and id=${d.id}`
        );
        await removeConversationMemory(tx, user, d.id);
        await tx.execute(
          sql`update turns set state='removed',input=null,reply=null,removed_at=now() where user_id=${user} and conversation_id=${d.id}`
        );
      } else if (op === 'agent-color') {
        // The colours changed after this backup, and to what is not in the register. So the old ones go instead of coming
        // back, also when an older entry still says them (MOMO-US-103).
        if (!Number.isSafeInteger(d.agent_version) || d.agent_version < 0)
          throw Error('unsupported color recovery record');
        await tx.execute(sql`update relations set
          agent_profile=agent_profile-'favoriteColor'-'companionFavoriteColor'-'companionFavoriteColorSource',
          agent_version=greatest(agent_version,${d.agent_version}) where user_id=${user}`);
        await tx.execute(sql`update turns set used_keys=array_append(used_keys,'companion-color:retired')
          where user_id=${user} and state='committed' and not ('companion-color:retired'=any(used_keys))
          and exists(select 1 from unnest(used_keys) k where k like 'companion-color:%' and k<>'companion-color:retired')`);
      } else {
        const full = d.fact_key === 'all';
        await tx.execute(
          sql`insert into deletions select * from jsonb_populate_record(null::deletions,${JSON.stringify(d)}::jsonb)`
        );
        await tx.execute(
          sql`update accounts set data_version=${d.version},source_no=greatest(source_no,${d.cutoff}) where user_id=${user} and data_version<${d.version}`
        );
        await dropDependents(tx, user, Array.isArray(d.sources) ? d.sources : []);
        // A snapshot from before 0013 still stores the original colors as preferences.
        // The same scope as the original deletion, for every kind of memory.
        await tx.execute(
          sql`delete from memory_items where user_id=${user} and ((source_no<=${d.cutoff} and (${full}
            or (kind='fact' and (key=${d.fact_key}
              or (${d.fact_key}='color' and key='preference' and value in ('蓝色','绿色'))
              or source_no=any((select extras from deletions where id=${d.id})::int[])))
            or (kind in ('event','told','note') and source_no=any((select sources from deletions where id=${d.id})::int[]))
            or (kind='habit' and source_no=any((select sources from deletions where id=${d.id})::int[])
              and (state<>'confirmed' or source_no=any((select extras from deletions where id=${d.id})::int[])))))
            or corrected_by in (select t.id from turns t join deletions x on x.id=${d.id} where t.user_id=${user} and t.source_no=any(x.sources)))`
        );
        // People and traits: the chosen kind or item, then whatever rested on the removed messages.
        const [kind, item] = String(d.fact_key).split(':');
        if (kind === 'people' || kind === 'traits' || kind === 'notes')
          await tx.execute(
            sql`delete from memory_items where user_id=${user} and kind=${{ people: 'person', traits: 'trait', notes: 'note' }[kind]} and source_no<=${d.cutoff}`
          );
        else if ((kind === 'person' || kind === 'trait' || kind === 'note') && item)
          await tx.execute(sql`delete from memory_items where user_id=${user} and kind=${kind} and id=${item}::uuid`);
        // People added by hand rest on no message, so only the choice itself says which ones went.
        if (kind === 'people')
          await tx.execute(sql`delete from manual_people where user_id=${user} and created_at<=${d.created_at}`);
        else if (kind === 'person' && item)
          await tx.execute(sql`delete from manual_people where user_id=${user} and id=${item}::uuid`);
        await dropSources(tx, user, Array.isArray(d.sources) ? d.sources : []);
        await dropUndecided(tx, user);
        if (!full)
          await tx.execute(sql`update relations r set agent_profile=agent_profile-'companionFavoriteColor'-'companionFavoriteColorSource',agent_version=agent_version+1
          from deletions d where r.user_id=${user} and d.id=${d.id} and (r.agent_profile->>'companionFavoriteColorSource')::int=any(d.sources)`);
        await tx.execute(
          sql`update memory_items f set retained_by=${d.id} from deletions d where f.user_id=${user} and f.kind in ('fact','habit') and d.id=${d.id} and f.source_no=any(d.sources)`
        );
        await tx.execute(sql`update turns t set state='removed',used_keys='{}',context_sources='{}',input=null,reply=null,removed_at=now(),lease_until=null from deletions d
       where t.user_id=${user} and d.id=${d.id} and t.source_no<=d.cutoff and (${full} or t.source_no=any(d.sources) or d.fact_key=any(t.used_keys))`);
        await tx.execute(sql`insert into outbox(user_id,operation,reference,data_version,consent_version)
        select a.user_id,op,${d.id},${d.version},a.memory_version from accounts a cross join unnest(array['online','external','backup']) op where a.user_id=${user} on conflict do nothing`);
        if (full) {
          await tx.execute(sql`delete from relations where user_id=${user}`);
          await tx.execute(sql`delete from emotion_changes where user_id=${user}`);
          await tx.execute(sql`delete from login_sessions where user_id=${user}`);
          await tx.execute(sql`delete from local_credentials where user_id=${user}`);
          await tx.execute(sql`delete from apple_identities where user_id=${user}`);
          await tx.execute(sql`delete from registrations where user_id=${user}`);
          await tx.execute(sql`delete from manual_people where user_id=${user}`);
          await tx.execute(sql`update complaints set body=null,answer=null where user_id=${user}`);
          await tx.execute(
            sql`update conversations set revoked_at=now(),login_id=null,client=null,client_name=null where user_id=${user}`
          );
          await tx.execute(
            sql`update accounts set deleted_at=now(),memory=false,reflection=false,events=false,people=false,traits=false,speech=false,speech_target=null,greeting=false,memory_version=memory_version+1,speech_version=speech_version+1,greeting_version=greeting_version+1,paused_at=null,minor_at=null,suspended_at=null,last_input=null,timezone=null,region='unknown',greeting_start=null,greeting_quieted_at=null,onboarding=null,onboarding_at=null,memory_hint_at=null where user_id=${user}`
          );
        }
      }
    }
    // A reflection may refer to a surviving turn even though the account's
    // consent or data version changed. Retire stale leases before reopening.
    await tx.execute(sql`update outbox o set state='cancelled',lease_until=null
      from accounts a where a.user_id=o.user_id and o.operation='reflect'
      and o.state in ('queued','processing','failed')
      and (a.deleted_at is not null or not a.memory
        or o.data_version<>a.data_version or o.consent_version<>a.memory_version)`);
    // The register does not say which logins were stopped after the backup. Bringing one back could let a lost phone in
    // again, so everyone logs in once more and devices are bound again (MOMO-US-601).
    await tx.execute(sql`delete from login_sessions`);
    // Nor what was asked, answered or put away since. Nobody is asked the same thing twice (MOMO-US-308).
    await tx.execute(
      sql`update greetings set hidden_at=now(),body=null,result=coalesce(result,'withdrawn') where hidden_at is null`
    );
    // The same for what operators handed out or switched on (MOMO-US-404).
    await tx.execute(sql`select admin.after_restore()`);
    await tx.execute(sql`update recovery.head set seq=${trusted.seq},digest=${trusted.digest}`);
    // A copy from before 0040 still says the colours, and they stay behind here.
    await tx.execute(sql`select recovery.clean()`);
    await tx.execute(sql`alter table accounts enable trigger record_access`);
    await tx.execute(sql`alter table conversations enable trigger record_revoke`);
    await tx.execute(sql`alter table deletions enable trigger record_erasure`);
    await tx.execute(sql`alter table relations enable trigger record_agent_color`);
    await tx.execute(sql`alter table accounts enable trigger record_disabled`);
    await tx.execute(sql`alter table accounts enable trigger record_minor`);
    await tx.execute(sql`alter table accounts enable trigger record_suspended`);
    await tx.execute(sql`alter table local_credentials enable trigger record_credential`);
    await tx.execute(sql`alter table registrations enable trigger record_contact`);
    // What this finds left over belongs to the changes above, so the register ends where they do.
    await tx.execute(sql`select maintain_retention()`);
    await tx.execute(sql`alter table memory_items enable trigger record_corrected`);
    await tx.execute(sql`alter table memory_items enable trigger record_dropped`);
  });
  await db.execute(sql`reindex table memory_items`);
  await db.execute(sql`reindex table turns`);
}
