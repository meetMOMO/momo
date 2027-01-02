import { randomInt } from 'node:crypto';
import { asUser, rememberApple, sql, type Database, type Transaction } from '@meetmomo/momo-database';
import { keep, makeCode, matches, readCode, weakPassword } from '@meetmomo/momo-probe/secret';
import { z } from 'zod';
import { authorized, Denied, lockAccount, type Session } from './store.js';

const password = z
  .string()
  .min(8)
  .max(128)
  .refine(value => value.trim().length >= 8);
const accountName = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_-]{1,32}$/);
export const knownTimezone = z
  .string()
  .min(1)
  .max(80)
  .refine(zone => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: zone });
      return true;
    } catch {
      return false;
    }
  });
// One that others would guess (MOMO-US-404). Only for a password that is being set: whoever has such a one can log in.
// It is no wrong guess either, so it is not counted as one.
export class WeakPassword extends Error {}
function chosen(next: string, user: string) {
  if (weakPassword(next, user.replace(/^local:/, ''))) throw new WeakPassword();
}
const credentials = z.strictObject({
  user: accountName,
  password,
  register: z.boolean().optional(),
  timezone: knownTimezone.optional()
});

// Work that belongs in the transaction that creates the account. If any part fails, none of it happened.
type Around = {
  before?: (tx: Transaction) => Promise<void>;
  after?: (tx: Transaction, user: string) => Promise<void>;
};
// Creating the account and binding what it is opened with are atomic. Taken names are refused, including deleted ones.
function openAccount(
  db: Database,
  user: string,
  // Or what `before` finds out.
  region: string | (() => string),
  { before, after }: Around,
  // Writes down how this person gets in again. `false`: somebody else already has it.
  bind: (tx: Transaction) => Promise<boolean>
) {
  return asUser(db, user, async tx => {
    await before?.(tx);
    const created = await tx.execute(
      sql`insert into accounts(user_id,region) values (${user},${typeof region === 'string' ? region : region()}) on conflict do nothing`
    );
    if (!created.rowCount || !(await bind(tx))) throw new Denied(409);
    await after?.(tx, user);
  });
}
export async function createAccount(
  db: Database,
  name: string,
  secret: string,
  region: string | (() => string) = 'unknown',
  around: Around = {}
) {
  const user = `local:${accountName.parse(name)}`;
  const given = password.parse(secret);
  chosen(given, user);
  const { salt, key } = await keep(given);
  await openAccount(db, user, region, around, async tx => {
    await tx.execute(sql`insert into local_credentials(user_id,salt,verifier) values (${user},${salt},${key})`);
    return true;
  });
  return user;
}
// For somebody Apple vouches for (MOMO-US-615). There is no password. The name only tells accounts apart, on the console
// and in a complaint, so it says nothing about the person or their Apple account.
const letters = 'abcdefghjkmnpqrstuvwxyz23456789';
export async function createAppleAccount(
  db: Database,
  subject: string,
  region: string | (() => string),
  around: Around = {}
) {
  const user = `local:apple-${Array.from({ length: 10 }, () => letters[randomInt(letters.length)]).join('')}`;
  await openAccount(db, user, region, around, tx => rememberApple(tx, user, subject));
  return user;
}

// Never provision on a failed login. `open` is whether anyone may register here. A server says no (MOMO-US-401), and
// says it before looking at the name, so the answer does not reveal which names exist.
export async function localLogin(db: Database, body: unknown, open = true) {
  const { user: name, password, register, timezone } = credentials.parse(body);
  if (register) {
    if (!open) throw new Denied(403);
    return { user: await createAccount(db, name, password), timezone, credential: 0 };
  }
  const user = `local:${name}`;
  const stored = await readCredential(db, user);
  // An unknown name costs the same work as a known one.
  if (!(await matches(password, stored)) || !stored) throw new Denied(401);
  // The version the password was checked against. Opening the session re-checks it under the account lock.
  return { user, timezone, credential: stored.version };
}

type Credential = {
  salt: string;
  key: string;
  version: number;
  recovery_salt: string | null;
  recovery_verifier: string | null;
  recovery_version: number;
};
const readCredential = (db: Database, user: string) =>
  asUser(
    db,
    user,
    async tx =>
      (
        await tx.execute<Credential>(
          sql`select salt,verifier as key,version,recovery_salt,recovery_verifier,recovery_version
            from local_credentials where user_id=${user}`
        )
      ).rows[0]
  );

const change = z
  .strictObject({ current: z.string().min(1).max(128).optional(), next: password })
  .refine(value => value.next !== value.current);

// Changing the password ends every other login of the account in the same transaction. The current login stays.
// A wrong current password is a 403, not a 401: the page treats 401 as an expired login and would sign the user out.
// After a login with a temporary password there is no current one to ask for, and the change opens the account again.
export async function changePassword(db: Database, session: Session, body: unknown) {
  const { current, next } = change.parse(body);
  chosen(next, session.user);
  const restricted = await authorized(db, session, async (_tx, _a, restricted) => restricted, 'share', true);
  const stored = await readCredential(db, session.user);
  // No 401: the login is good, there is just no password to change (MOMO-US-615).
  if (!stored) throw new Denied(409);
  // When the answer to a change gets lost it is asked for again, with a current password that is wrong by now. Whoever
  // names the one the account has as the new one knows it, so that is done once more instead of refused (MOMO-US-509).
  if (!restricted && !(await matches(current ?? '', stored)) && !(await matches(next, stored))) throw new Denied(403);
  if (restricted && (await matches(next, stored))) throw new Denied(400);
  const { salt, key } = await keep(next);
  await authorized(
    db,
    session,
    async tx => {
      // Another change or a deletion between the check and this write leaves the row at another version.
      const changed = await tx.execute(
        sql`update local_credentials set salt=${salt},verifier=${key},version=version+1,temporary=null
          where user_id=${session.user} and version=${stored.version}`
      );
      if (!changed.rowCount) throw new Denied(409);
      await tx.execute(sql`delete from login_sessions where user_id=${session.user} and id<>${session.id}`);
      await tx.execute(sql`update login_sessions set restricted=false where id=${session.id} and restricted`);
    },
    'update',
    true
  );
}

// The code that sets a new password without the old one (MOMO-US-509). It is handed out once, when the account has none
// yet, or again to whoever knows the password. What is kept cannot be turned back into it.
export async function giveRecoveryCode(db: Database, session: Session, secret?: string) {
  const stored = await readCredential(db, session.user);
  if (!stored) {
    // An ended login or a deleted account says so itself. What is left has no password a code could stand in for.
    await authorized(db, session, async () => {}, 'share');
    throw new Denied(409);
  }
  if (secret !== undefined && !(await matches(secret, stored))) throw new Denied(403);
  if (secret === undefined && stored.recovery_verifier) throw new Denied(409);
  const code = makeCode();
  const { salt, key } = await keep(readCode(code));
  await authorized(db, session, async tx => {
    const changed = await tx.execute(
      sql`update local_credentials set recovery_salt=${salt},recovery_verifier=${key},recovery_version=recovery_version+1
        where user_id=${session.user} and version=${stored.version} and recovery_version=${stored.recovery_version}`
    );
    if (!changed.rowCount) throw new Denied(409);
  });
  return code;
}

const recovery = z.strictObject({ user: accountName, code: z.string().min(1).max(64), next: password });
// One answer for a wrong code, an unknown name, an account without a code and one that is closed, at the same cost.
export async function recoverAccount(db: Database, body: unknown) {
  const { user: name, code, next } = recovery.parse(body);
  const user = `local:${name}`;
  chosen(next, user);
  const stored = await readCredential(db, user);
  const kept =
    stored?.recovery_salt && stored.recovery_verifier
      ? { salt: stored.recovery_salt, key: stored.recovery_verifier }
      : undefined;
  if (!(await matches(readCode(code), kept)) || !stored) throw new Denied(401);
  const fresh = makeCode();
  const [password, nextCode] = await Promise.all([keep(next), keep(readCode(fresh))]);
  await asUser(db, user, async tx => {
    await lockAccount(tx, user);
    const changed = await tx.execute(
      sql`update local_credentials set salt=${password.salt},verifier=${password.key},version=version+1,temporary=null,
          recovery_salt=${nextCode.salt},recovery_verifier=${nextCode.key},recovery_version=recovery_version+1
        where user_id=${user} and version=${stored.version} and recovery_version=${stored.recovery_version}`
    );
    if (!changed.rowCount) throw new Denied(401);
    await tx.execute(sql`delete from login_sessions where user_id=${user}`);
  });
  return fresh;
}
