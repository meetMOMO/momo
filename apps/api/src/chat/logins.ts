import { sign, verify } from 'hono/jwt';
import { asUser, iso, sql, type Database, type Transaction } from '@meetmomo/momo-database';
import { uuid, type AppTokens, type LoginRecord } from '@meetmomo/momo-contract';
import { authorized, Denied, lockAccount, type Session } from './store.js';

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
async function readToken(key: string, kind: Kind, token: string): Promise<Claims> {
  try {
    const payload = await verify(token, key, { alg: 'HS256', iss: issuer, aud: audience[kind] });
    const { sub, jti, pair, end, exp } = payload as Record<string, unknown>;
    const whole = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value);
    if (payload.iss !== issuer || payload.aud !== audience[kind] || typeof sub !== 'string') throw new Denied(401);
    if (kind !== 'device' && !(whole(pair) && whole(exp) && (exp as number) > Date.now() / 1000)) throw new Denied(401);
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
// copied. Nobody can tell whose copy it is, so this login ends and the password is needed again, and with it every login
// that it gave to another device (MOMO-US-609). Others keep theirs.
export async function exchange(
  db: Database,
  key: string,
  token: string,
  idleMs: number,
  admit: (user: string) => void
): Promise<AppTokens> {
  const { sub: user, jti: id, pair, exp } = await readToken(key, 'refresh', token);
  admit(user);
  const end = new Date(exp! * 1000);
  const next = await asUser(db, user, async tx => {
    await lockAccount(tx, user);
    const [row] = (
      await tx.execute<{ refresh_no: number; overlap: boolean; over: boolean }>(
        sql`select refresh_no,(refresh_seen is null or refresh_seen>clock_timestamp()-${overlapMs}*interval '1 millisecond') as overlap,
          expires<=clock_timestamp() as over from login_sessions where id=${id} and user_id=${user} and ${phones} for update`
      )
    ).rows;
    if (row?.over) return;
    // Logged out with one copy while another is still in use. Nobody logs out and then goes on.
    if (!row) return void (await stopGiven(tx, user, id));
    if (pair === row.refresh_no) {
      await tx.execute(sql`update login_sessions set refresh_no=refresh_no+1,refresh_seen=null,last_used=clock_timestamp(),
        expires=least(clock_timestamp()+${idleMs}*interval '1 millisecond',${end}::timestamptz) where id=${id}`);
      return row.refresh_no + 1;
    }
    if (pair === row.refresh_no - 1 && row.overlap) return row.refresh_no;
    await stopGiven(tx, user, id);
    await stopLogin(tx, user, id);
  });
  if (next === undefined) throw new Denied(401);
  return tokens(key, user, id, next, end);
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
const stopGiven = (tx: Transaction, user: string, id: string) =>
  tx.execute(sql`delete from login_sessions where given_by=${id} and user_id=${user}`);
// One login ends another. What the other one gave away stays, because somebody who had the password looked at the list.
export async function stopOther(tx: Transaction, s: Session, id: string) {
  if (id !== s.id)
    await tx.execute(sql`update login_sessions set given_by=null where given_by=${id} and user_id=${s.user}
      and exists(select 1 from login_sessions where id=${s.id} and given_by is null)`);
  return stopLogin(tx, s.user, id);
}
// Everything that belongs to a login goes with its row. A call or an event stream notices on its next check.
export async function stopLogin(tx: Transaction, user: string, id: string) {
  return !!(await tx.execute(sql`delete from login_sessions where id=${id} and user_id=${user}`)).rowCount;
}
