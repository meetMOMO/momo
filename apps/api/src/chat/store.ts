import {
  answerOpening,
  asUser,
  conversationFeedback,
  openingsAsked,
  sql,
  stopReplies,
  withdrawOpenings,
  type AccountRow,
  type Database,
  type Transaction,
  type TurnRow
} from '@meetmomo/momo-database';
import {
  asksToStop,
  baseline,
  describe,
  endsCall,
  saysMinor,
  unsavedSensitive,
  version,
  type Halt,
  type Kind,
  type Screening,
  type Vad
} from '@meetmomo/momo-core';
import type { AccessError, AppleError, ClientType, RegisterError, Reply } from '@meetmomo/momo-contract';

// `until`: a server login ends then, however much it is used (MOMO-US-401). `refresh`: a phone's login, and which of its
// token pairs was shown (MOMO-US-601).
export type Session = { user: string; id: string; until?: Date; refresh?: number };
// `select *` from accounts and `returning *` from turns, derived from the table definitions (see Row).
export type Account = AccountRow;
// A claimed turn is queued or processing, so its input is present. Its kind is checked by the database.
export type Turn = Omit<TurnRow, 'kind' | 'input'> & { kind: Kind; input: string };
export type Relation = { version: number; vad: Vad; updated_at: string };
// What a message may touch (MOMO-US-624). Without limits it may use and keep what the account allows.
export type Limits = { recall: boolean; remember: 'auto' | 'ask' | 'no' };
export class Denied extends Error {
  constructor(public status: 400 | 401 | 403 | 404 | 409 | 410 | 429 | 503) {
    super('unavailable');
  }
}
// A refusal the page explains, sent as a 403 with the reason.
export class Refused extends Error {
  constructor(public reason: RegisterError | AccessError | AppleError) {
    super(reason);
  }
}
export class Stale extends Error {}
// 'update' serializes against every other writer of the account. 'share' still waits for a pending writer
// and blocks one while held, but concurrent read-only checks (watchdog, event stream) no longer queue behind
// each other. Never write the accounts row inside a 'share' transaction: two upgrades would deadlock.
export type LockMode = 'update' | 'share';
export async function lockAccount(tx: Transaction, user: string, mode: LockMode = 'update') {
  if (!(await tx.execute(sql`select 1 where channel_available('text')`)).rowCount) throw new Denied(503);
  const [account] = (
    await tx.execute<Account>(
      // One an operator disabled is like one that does not exist (MOMO-US-502).
      sql`select * from accounts where user_id=${user} and deleted_at is null and disabled_at is null ${mode === 'share' ? sql`for share` : sql`for update`}`
    )
  ).rows;
  if (!account) throw new Denied(401);
  return account;
}
// Why no answers are written now, if they are not (MOMO-US-510). A minor's messages have a kind of their own.
export async function haltedBy(tx: Transaction, account: Pick<Account, 'suspended_at'>): Promise<Halt | undefined> {
  if (account.suspended_at) return 'suspended';
  return (await tx.execute(sql`select 1 where channel_available('replies')`)).rowCount ? undefined : 'paused';
}
export function authorized<T>(
  db: Database,
  s: Session,
  run: (tx: Transaction, account: Account, restricted: boolean) => Promise<T>,
  mode: LockMode = 'update',
  // Only for setting a new password and logging out: what a login with a temporary password may do (MOMO-US-502).
  restrictedToo = false
) {
  return asUser(db, s.user, async tx => {
    const account = await lockAccount(tx, s.user, mode);
    const [active] = (
      await tx.execute<{ restricted: boolean }>(
        sql`select restricted from login_sessions where id=${s.id} and user_id=${s.user} and expires>clock_timestamp()`
      )
    ).rows;
    if (!active) throw new Denied(401);
    if (active.restricted && !restrictedToo) throw new Refused('new_password_needed');
    return run(tx, account, active.restricted);
  });
}
// The login that lets another one in, if one does (MOMO-US-609), and the number of the pair of tokens it has had since.
export type Voucher = { id: string; no: number; claim: () => boolean };
export async function openSession(
  db: Database,
  user: string,
  id: string,
  expires: Date,
  region: string,
  timezone?: string,
  // Local accounts only: the credential version the password was checked against.
  credential?: number,
  client: { type: ClientType; name?: string } = { type: 'web' },
  voucher?: Voucher
) {
  return asUser(db, user, async tx => {
    await tx.execute(sql`insert into accounts(user_id,region) values (${user},${region}) on conflict do nothing`);
    const account = await lockAccount(tx, user);
    // A password change holds this same account lock. A login that checked the old password cannot get in after it.
    let restricted = false;
    if (credential !== undefined) {
      const [stored] = (
        await tx.execute<{ temporary: string | null }>(
          sql`select temporary from local_credentials where user_id=${user} and version=${credential}`
        )
      ).rows;
      // A temporary password is good for one login (MOMO-US-502), on the page, where a new one can be set.
      if (!stored || stored.temporary === 'used') throw new Denied(401);
      if (stored.temporary) {
        if (client.type !== 'web') throw new Refused('new_password_needed');
        restricted = true;
        await tx.execute(sql`update local_credentials set temporary='used' where user_id=${user}`);
      }
    }
    if (voucher) {
      // Locked, because stopping it at the same moment must either come first or find the new login in the list.
      const [active] = (
        await tx.execute<{ restricted: boolean }>(
          sql`select restricted from login_sessions
            where id=${voucher.id} and user_id=${user} and expires>clock_timestamp() for share`
        )
      ).rows;
      if (!active) throw new Denied(401);
      if (active.restricted) throw new Refused('new_password_needed');
      if (!voucher.claim()) throw new Denied(401);
    }
    if (timezone && timezone !== account.timezone)
      await tx.execute(sql`update accounts set timezone=${timezone} where user_id=${user}`);
    await tx.execute(
      sql`insert into relations(user_id,rules,vad,updated_at) values (${user},${version.rules},${JSON.stringify(baseline)}::jsonb,now()) on conflict do nothing`
    );
    await tx.execute(
      sql`insert into login_sessions(id,user_id,expires,client,name,restricted,given_by,given_no)
        values (${id},${user},${expires},${client.type},${client.name ?? null},${restricted},${voucher?.id ?? null},${voucher?.no ?? null})`
    );
    return { restricted };
  });
}
// Moves the end of a used login to `idleMs` from now, and notes that it was used. A login that already ended stays ended,
// and nothing is written more than once per small part of the idle time. The first use of a phone's new token pair is
// written at once: from then on the pair before it is worth nothing (MOMO-US-601).
export function renewSession(db: Database, s: Session, idleMs: number) {
  const due = Math.min(idleMs / 10, 5 * 60_000);
  const pair = s.refresh ?? null;
  return asUser(db, s.user, tx =>
    tx.execute(sql`update login_sessions set expires=next.expires,last_used=clock_timestamp(),
        refresh_seen=case when refresh_no=${pair}::int then coalesce(refresh_seen,clock_timestamp()) else refresh_seen end
      from (select least(clock_timestamp()+${idleMs}*interval '1 millisecond',${s.until ?? null}::timestamptz) as expires) next
      where id=${s.id} and user_id=${s.user} and login_sessions.expires>clock_timestamp()
        and (abs(extract(epoch from next.expires-login_sessions.expires))*1000>${due}
          or last_used<clock_timestamp()-${due}*interval '1 millisecond'
          or (refresh_no=${pair}::int and refresh_seen is null))`)
  );
}
// Only that part of it, for requests that are no sign of a person: they must not keep a login alive, but the pair before
// this one is worth nothing from here on all the same.
export function noticePair(db: Database, s: Session) {
  if (s.refresh === undefined) return;
  return asUser(db, s.user, tx =>
    tx.execute(sql`update login_sessions set refresh_seen=clock_timestamp()
      where id=${s.id} and user_id=${s.user} and refresh_no=${s.refresh} and refresh_seen is null`)
  );
}
export async function conversation(tx: Transaction, id: string) {
  const [row] = (
    await tx.execute<{ id: string; cursor: number; revision: number }>(
      sql`select id,cursor,revision from conversations where id=${id} and revoked_at is null`
    )
  ).rows;
  if (!row) throw new Denied(404);
  return row;
}
// It remembers which login started it, so that the list can say where (MOMO-US-604).
export async function startConversation(tx: Transaction, session: Session, id: string) {
  await tx.execute(sql`insert into conversations(id,user_id,login_id,client,client_name)
    select ${id},${session.user},l.id,l.client,l.name from login_sessions l where l.id=${session.id}`);
}
export async function register(
  tx: Transaction,
  account: Account,
  conversationId: string,
  clientId: string,
  input: string,
  screening: Screening | Kind | undefined,
  at = new Date(),
  externalTarget: string | null = null,
  // How long the input check took before registration. received_at starts after it.
  screenMs?: number,
  calendar?: { messageAt: Date; zone: string | null },
  speechVersion?: number,
  // Whether a resend with the same id may belong to a message accepted for this receiver.
  accepts = (stored: string | null) => stored === externalTarget,
  limits: Limits = { recall: true, remember: 'auto' },
  // Whether somebody answers appeals, so that a stop can be ended again. A developer's machine has nobody.
  staffed = false,
  // The question of Momo's this message answers (MOMO-US-308). One that is gone by now is no reason to refuse the message.
  opening?: string
) {
  await conversation(tx, conversationId);
  const [existing] = (
    await tx.execute<Pick<TurnRow, 'id' | 'state' | 'input' | 'kind' | 'external_target'>>(
      sql`select id,state,input,kind,external_target from turns where conversation_id=${conversationId} and client_message_id=${clientId}`
    )
  ).rows;
  if (existing) {
    if (existing.state === 'removed') throw new Denied(410);
    if (existing.input !== input || !accepts(existing.external_target)) throw new Denied(409);
    return { id: existing.id, state: existing.state, urgent: existing.kind === 'crisis' };
  }
  // Only a retry of an existing message can omit the check. Never register an unchecked input.
  if (screening === undefined) throw new Denied(409);
  const checked = typeof screening === 'string' ? describe({ label: 'none' }, false) : screening;
  const screened = typeof screening === 'string' ? screening : screening.kind;
  // MOMO-US-013 AC6: whoever says they are under 18 gets no replies from then on. Help for a crisis or for somebody else
  // still goes out. A device in a room may have heard a visitor, so only the conversation at hand stops there.
  const minor = saysMinor(input, at);
  const own = staffed && limits.remember === 'auto';
  if (minor && own) await stopReplies(tx, account.user_id, at);
  const stopped =
    minor ||
    !!account.minor_at ||
    (!own &&
      !!(
        await tx.execute(
          sql`select 1 from turns where conversation_id=${conversationId} and kind='minor' and removed_at is null limit 1`
        )
      ).rowCount);
  const kind = stopped && screened !== 'crisis' && screened !== 'other' ? ('minor' as const) : screened;
  // Empty when no model looked at it, so that nobody later reads it as a clean result.
  const result = checked.fault ? `fault:${checked.fault}` : (checked.label ?? null);
  const id = crypto.randomUUID();
  const source = account.source_no + 1;
  await tx.execute(
    sql`update accounts set source_no=${source},last_input=${at},paused_at=case when ${kind}='crisis' then clock_timestamp() else paused_at end where user_id=${account.user_id}`
  );
  await tx.execute(
    sql`update greetings set hidden_at=${at},body=null,result='changed' where user_id=${account.user_id} and sent_at is null and hidden_at is null`
  );
  const answers = opening !== undefined && (await answerOpening(tx, account, opening, at)) ? opening : null;
  // Nobody who needs help is asked how the interview went.
  if (kind === 'crisis') await withdrawOpenings(tx, account.user_id);
  // MOMO-US-015: whoever says “不聊了” does not get the answers that were still being written. Help is never dropped.
  if (kind !== 'crisis' && kind !== 'other' && asksToStop(input))
    await cancelTurns(tx, account.user_id, conversationId);
  const timings = screenMs === undefined ? null : JSON.stringify({ screen: Math.max(0, Math.round(screenMs)) });
  const calendarTime = kind === 'normal' && account.memory && calendar?.zone ? calendar : undefined;
  const playback =
    kind === 'normal' && account.speech && account.speech_version === speechVersion ? speechVersion : null;
  await tx.execute(sql`insert into turns(id,user_id,conversation_id,client_message_id,source_no,input,kind,message_at,received_timezone,data_version,memory_version,external_target,screen,screen_keyword,screen_version,timings,speech_version,recall,remember,greeting_id)
    values (${id},${account.user_id},${conversationId},${clientId},${source},${input},${kind},${calendarTime?.messageAt ?? null},${calendarTime?.zone ?? null},${account.data_version},${account.memory_version},${externalTarget},
      ${typeof screening === 'string' ? null : result},${typeof screening === 'string' ? null : checked.keyword},${typeof screening === 'string' ? null : checked.version},${timings}::jsonb,${playback},${limits.recall},${limits.remember},${answers})`);
  if (kind === 'crisis')
    await tx.execute(
      sql`insert into safety_cases(turn_id,user_id,protocol,region,status) values (${id},${account.user_id},${version.protocol},${account.region},'pending')`
    );
  await tx.execute(
    sql`update conversations set revision=revision+1 where id=${conversationId} and user_id=${account.user_id}`
  );
  return { id, state: 'queued', urgent: kind === 'crisis' };
}

// What was not answered yet: one message, or every ordinary one of a conversation. Whoever writes an answer to it finds
// the claim gone and drops the draft.
export async function cancelTurns(tx: Transaction, user: string, conversationId: string, client?: string) {
  const changed = await tx.execute(
    sql`update turns set state='cancelled',lease_until=null where user_id=${user} and conversation_id=${conversationId}
      and state in ('queued','processing','paused') and ${client === undefined ? sql`kind='normal'` : sql`client_message_id=${client}`}`
  );
  if (changed.rowCount)
    await tx.execute(sql`update conversations set revision=revision+1 where id=${conversationId} and user_id=${user}`);
  return !!changed.rowCount;
}

// The most replies one read returns. A phone reads a conversation from its start to its end. The page shows the end and
// goes back from there when it is asked to.
const pageSize = { forward: 500, backward: 100 };
// A separate delivery cursor lets safety responses overtake an unresolved normal turn without hiding its later result.
// With `before` it reads the last ones that stand before that cursor, still in order.
export async function read(
  tx: Transaction,
  conversationId: string,
  { after, before }: { after: number; before?: number },
  account: Pick<Account, 'memory' | 'memory_version'>
) {
  const info = await conversation(tx, conversationId);
  const size = before === undefined ? pageSize.forward : pageSize.backward;
  const { rows } = await tx.execute<{
    reply_id: string;
    client_message_id: string;
    input: string;
    reply: string;
    kind: Kind;
    cursor: number;
    memory_version: number;
    used_keys: string[];
    reply_tone: Reply['tone'] | null;
    greeting_id: string | null;
  }>(sql`
    select reply_id,client_message_id,input,reply,kind,cursor,memory_version,used_keys,reply_tone,greeting_id from turns where conversation_id=${conversationId}
    and state='committed' and removed_at is null and cursor>${after}
    ${before === undefined ? sql`order by cursor` : sql`and cursor<${before} order by cursor desc`} limit ${size + 1}`);
  // One more than asked for says that there are others.
  const more = rows.length > size;
  if (more) rows.pop();
  if (before !== undefined) rows.reverse();
  const pending = (
    await tx.execute<{ client_message_id: string; state: string; input: string; greeting_id: string | null }>(
      sql`select client_message_id,state,input,greeting_id from turns
        where conversation_id=${conversationId} and state in ('queued','processing','paused') and removed_at is null order by source_no`
    )
  ).rows;
  // MOMO-US-308: what Momo had asked stands before the answer, for as long as the plan is there to ask about.
  const openings = await openingsAsked(
    tx,
    account.memory,
    [...rows, ...pending].map(({ greeting_id }) => greeting_id)
  );
  const asked = (id: string | null) => {
    const question = id && openings.get(id);
    return question ? { asked: question } : {};
  };
  // MOMO-US-114: a message with a kind of information that is never kept, sent while long-term memory is on, carries
  // `unsaved` so the page can say so once. Worked out from the message on every read. Nothing about it is stored.
  const replies = {
    rows: rows.map(({ memory_version, used_keys, reply_tone, greeting_id, ...row }) => {
      const noted = used_keys.flatMap(key => (key.startsWith('noted:') ? [key.slice('noted:'.length)] : []));
      return {
        ...row,
        ...asked(greeting_id),
        // MOMO-US-608: the face that goes with it.
        ...(reply_tone ? { tone: reply_tone } : {}),
        ...(account.memory &&
        memory_version === account.memory_version &&
        row.kind === 'normal' &&
        unsavedSensitive(row.input)
          ? { unsaved: true as const }
          : {}),
        // MOMO-US-115: what this reply kept, so the page can lead to it.
        ...(account.memory && noted.length ? { noted } : {}),
        // MOMO-US-015: a page that is listening stops after this one.
        ...(row.kind !== 'crisis' && row.kind !== 'other' && endsCall(row.input) ? { leaving: true as const } : {})
      };
    })
  };
  // Each reply carries the caller's own feedback on it, so a reload shows what they already said (MOMO-US-012).
  const [first, last] = [replies.rows[0], replies.rows.at(-1)];
  const feedback =
    first && last ? await conversationFeedback(tx, conversationId, first.cursor, last.cursor) : new Map();
  return {
    revision: info.revision,
    cursor: last?.cursor ?? after,
    more: more && before === undefined,
    ...(more && before !== undefined ? { earlier: first!.cursor } : {}),
    replies: replies.rows.map(row =>
      feedback.has(row.reply_id) ? { ...row, feedback: feedback.get(row.reply_id) } : row
    ),
    pending: pending.map(({ greeting_id, ...row }) => ({ ...row, ...asked(greeting_id) }))
  };
}

export async function claim(db: Database, user: string, leaseMs: number) {
  return asUser(db, user, async tx => {
    const a = await lockAccount(tx, user);
    const [turn] = (
      await tx.execute<Turn>(sql`
      update turns set claim_no=claim_no+1,state='processing',lease_until=clock_timestamp()+${leaseMs}*interval '1 millisecond'
      where id=(select t.id from turns t join conversations c on c.id=t.conversation_id
        where t.user_id=${user} and c.revoked_at is null and t.data_version=${a.data_version}
          and (t.state='queued' or (t.state='processing' and t.lease_until<=clock_timestamp()))
          and (t.kind<>'normal' or not exists (select 1 from turns p where p.conversation_id=t.conversation_id
            and p.source_no<t.source_no and p.kind='normal' and p.state in ('queued','processing','paused')))
        order by (t.kind='crisis') desc,t.source_no limit 1 for update of t skip locked) returning *`)
    ).rows;
    return turn;
  });
}

export async function validClaim(tx: Transaction, t: Turn, mode: LockMode = 'update') {
  const account = await lockAccount(tx, t.user_id, mode);
  if (account.data_version !== t.data_version || (t.kind === 'normal' && account.memory_version !== t.memory_version))
    throw new Stale();
  await conversation(tx, t.conversation_id);
  await tx.execute(
    mode === 'share'
      ? sql`select id from turns where id=${t.id} for share`
      : sql`select id from turns where id=${t.id} for update`
  );
  if (
    !(
      await tx.execute(sql`select 1 from turns where id=${t.id} and state='processing' and claim_no=${t.claim_no}
    and lease_until>clock_timestamp() and removed_at is null`)
    ).rowCount
  )
    throw new Stale();
  return account;
}
