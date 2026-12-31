import { sign, verify } from 'hono/jwt';
import { asUser, iso, sql, type Database, type Transaction } from '@meetmomo/momo-database';
import { uuid, type AppTokens, type LoginRecord } from '@meetmomo/momo-contract';
import type { Handoffs } from './handoff.js';
import { authorized, Denied, lockAccount, Refused, type Session } from './store.js';

// Logins of phones and devices, and the list of everything that is logged in (MOMO-US-601). The page keeps its cookie.
// A token is a signed statement and never stored, not even as a digest: the row says which statements still count, so
// a copy of the database holds nothing to log in with.
const issuer = 'momo-local';
const audience = { access: 'momo-app', refresh: 'momo-refresh', device: 'momo-device' } as const;
export const accessMs = 15 * 60_000;
// Two requests that both noticed the expired access token may exchange the same refresh token.
const overlapMs = 30_000;
const phones = sql`client in ('ios','android')`;

type Kind = keyof typeof audience;
type Claims = { sub: string; jti: string; pair?: number; end?: number; exp?: number };
const issue = (key: string, kind: Kind, payload: Claims) =>
  sign({ iss: issuer, aud: audience[kind], ...payload }, key, 'HS256');
// With `late`, a token that ran out is read as well.
async function readToken(key: string, kind: Kind, token: string, late = false): Promise<Claims> {
  try {
    const payload = await verify(token, key, { alg: 'HS256', iss: issuer, aud: audience[kind], exp: !late });
    const { sub, jti, pair, end, exp } = payload as Record<string, unknown>;
    const whole = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value);
    if (payload.iss !== issuer || payload.aud !== audience[kind] || typeof sub !== 'string') throw new Denied(401);
    if (kind !== 'device' && !(whole(pair) && whole(exp) && (late || (exp as number) > Date.now() / 1000)))
      throw new Denied(401);
    if (kind === 'access' && !whole(end)) throw new Denied(401);
    return { sub, jti: uuid.parse(jti), pair: pair as number, end: end as number, exp: exp as number };
  } catch {
    throw new Denied(401);
  }
}

// The same row and pair always give the same refresh token, so an exchange can be answered twice without storing it.
async function tokens(key: string, user: string, id: string, pair: number, end: Date): Promise<AppTokens> {
  const last = Math.floor(end.getTime() / 1000);
  const access = Math.min(Math.floor((Date.now() + accessMs) / 1000), last);
  return {
    user,
    login: id,
    access: await issue(key, 'access', { sub: user, jti: id, pair, end: last, exp: access }),
    accessExpires: new Date(access * 1000).toISOString(),
    refresh: await issue(key, 'refresh', { sub: user, jti: id, pair, exp: last }),
    refreshExpires: new Date(last * 1000).toISOString()
  };
}
export const firstTokens = (key: string, user: string, id: string, end: Date) => tokens(key, user, id, 0, end);

const scheme = /^Bearer ([\w.-]+)$/i;
export function bearer(header: string) {
  const token = scheme.exec(header)?.[1];
  if (!token) throw new Denied(401);
  return token;
}
export async function phoneSession(key: string, token: string): Promise<Session> {
  const { sub, jti, pair, end } = await readToken(key, 'access', token);
  return { user: sub, id: jti, until: new Date(end! * 1000), refresh: pair };
}

// A device keeps one token until its login is stopped. It opens the voice channel and nothing else.
export const deviceToken = (key: string, user: string, id: string) => issue(key, 'device', { sub: user, jti: id });
export async function deviceSession(key: string, token: string): Promise<Session> {
  const { sub, jti } = await readToken(key, 'device', token);
  return { user: sub, id: jti };
}

// Exchanges a refresh token for the next pair. An older one that comes back after the newer pair was used has been
// copied. Nobody can tell whose copy it is, so this login ends and the password is needed again. Others keep theirs.
//
// With `asking`, the answer also has a code for another device of the same person (MOMO-US-609). Asking takes a new pair
// like any exchange, and the login that comes from the code remembers which. So whoever asked with a copy is noticed: the
// phone comes back with an older pair than that, now or after months, and what the copy let in ends.
export async function exchange(
  db: Database,
  key: string,
  token: string,
  idleMs: number,
  codes: Handoffs,
  admit: (user: string, id: string) => void,
  asking = false
) {
  const { sub: user, jti: id, pair, exp } = await readToken(key, 'refresh', token, true);
  admit(user, id);
  const end = new Date(exp! * 1000);
  const next = await asUser(db, user, async tx => {
    await lockAccount(tx, user);
    // First, so that it also happens when this login is over, whatever the reason.
    const copied = await stopCopied(tx, user, id, pair!);
    const [row] = (
      await tx.execute<{ refresh_no: number; restricted: boolean; given: boolean; overlap: boolean }>(
        sql`select refresh_no,restricted,given_by is not null as given,
          (refresh_seen is null or refresh_seen>clock_timestamp()-${overlapMs}*interval '1 millisecond') as overlap
          from login_sessions where id=${id} and user_id=${user} and ${phones} and expires>clock_timestamp() for update`
      )
    ).rows;
    if (!row || end.getTime() <= Date.now()) return;
    const no = row.refresh_no;
    if (copied || !(pair === no || (pair === no - 1 && row.overlap))) return void (await stopLogin(tx, user, id));
    if (asking) {
      // One that was let in lets nobody else in.
      if (row.given) throw new Denied(403);
      if (row.restricted) throw new Refused('new_password_needed');
      // Two have this pair, or an answer got lost. An exchange without a code tells which, and does no harm.
      if (pair !== no) throw new Denied(409);
    }
    if (pair !== no) {
      // Whoever asked with this pair before may be somebody else. From here on both have the same one again.
      codes.drop(id);
      return { no };
    }
    await tx.execute(sql`update login_sessions set refresh_no=refresh_no+1,refresh_seen=null,last_used=clock_timestamp(),
      expires=least(clock_timestamp()+${idleMs}*interval '1 millisecond',${end}::timestamptz) where id=${id}`);
    return { no: no + 1, handed: asking ? codes.give({ user, id, no: no + 1 }) : undefined };
  });
  if (!next) throw new Denied(401);
  return { tokens: await tokens(key, user, id, next.no, end), handed: next.handed };
}

export const listLogins = (db: Database, s: Session) =>
  authorized(
    db,
    s,
    async tx =>
      (
        await tx.execute<LoginRecord>(
          sql`select id,client,name,created_at,last_used,id=${s.id} as current from login_sessions
            where user_id=${s.user} and expires>clock_timestamp() order by id=${s.id} desc,last_used desc,id`
        )
      ).rows.map(row => ({ ...row, created_at: iso(row.created_at), last_used: iso(row.last_used) })),
    'share'
  );
export const renameLogin = (db: Database, s: Session, id: string, name: string) =>
  authorized(
    db,
    s,
    async tx =>
      !!(await tx.execute(sql`update login_sessions set name=${name} where id=${id} and user_id=${s.user}`)).rowCount
  );
// The logins that somebody let in with a newer pair than the phone itself has.
const stopCopied = async (tx: Transaction, user: string, id: string, pair: number) =>
  !!(await tx.execute(sql`delete from login_sessions where given_by=${id} and user_id=${user} and given_no>${pair}`))
    .rowCount;
// The login ends itself. A phone then forgets its tokens, so this is the last time that its pair is seen.
export async function leave(tx: Transaction, s: Session) {
  if (s.refresh !== undefined) await stopCopied(tx, s.user, s.id, s.refresh);
  return stopLogin(tx, s.user, s.id);
}
// Everything that belongs to a login goes with its row. A call or an event stream notices on its next check.
export async function stopLogin(tx: Transaction, user: string, id: string) {
  return !!(await tx.execute(sql`delete from login_sessions where id=${id} and user_id=${user}`)).rowCount;
}
