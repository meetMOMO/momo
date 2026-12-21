import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { asUser, sql, type Database } from '@meetmomo/momo-database';
import { z } from 'zod';
import { authorized, Denied, type Session } from './store.js';

const derive = promisify(scrypt);
const password = z
  .string()
  .min(8)
  .max(128)
  .refine(value => value.trim().length >= 8);
const credentials = z.strictObject({
  user: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_-]{1,32}$/),
  password,
  register: z.boolean().optional(),
  timezone: z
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
    })
    .optional()
});

// Never provision on a failed login. Account creation and binding its verifier are atomic.
export async function localLogin(db: Database, body: unknown) {
  const { user: name, password, register, timezone } = credentials.parse(body);
  const user = `local:${name}`;
  const stored = register ? undefined : await readCredential(db, user);
  const salt = stored?.salt ?? randomBytes(16).toString('hex');
  const key = (await derive(password, salt, 64)) as Buffer;
  if (register) {
    await asUser(db, user, async tx => {
      const result = await tx.execute(sql`insert into accounts(user_id) values (${user}) on conflict do nothing`);
      if (!result.rowCount) throw new Denied(409);
      await tx.execute(
        sql`insert into local_credentials(user_id,salt,verifier) values (${user},${salt},${key.toString('hex')})`
      );
    });
  } else if (!stored || !timingSafeEqual(key, Buffer.from(stored.verifier, 'hex'))) throw new Denied(401);
  // The version the password was checked against. Opening the session re-checks it under the account lock.
  return { user, timezone, credential: stored?.version ?? 0 };
}

type Credential = { salt: string; verifier: string; version: number };
const readCredential = (db: Database, user: string) =>
  asUser(
    db,
    user,
    async tx =>
      (await tx.execute<Credential>(sql`select salt,verifier,version from local_credentials where user_id=${user}`))
        .rows[0]
  );

const change = z
  .strictObject({ current: z.string().min(1).max(128), next: password })
  .refine(value => value.next !== value.current);

// Changing the password ends every other login of the account in the same transaction. The current login stays.
// A wrong current password is a 403, not a 401: the page treats 401 as an expired login and would sign the user out.
export async function changePassword(db: Database, session: Session, body: unknown) {
  const { current, next } = change.parse(body);
  const stored = await readCredential(db, session.user);
  if (!stored) throw new Denied(401);
  const supplied = (await derive(current, stored.salt, 64)) as Buffer;
  if (!timingSafeEqual(supplied, Buffer.from(stored.verifier, 'hex'))) throw new Denied(403);
  const salt = randomBytes(16).toString('hex');
  const key = (await derive(next, salt, 64)) as Buffer;
  await authorized(db, session, async tx => {
    // Another change or a deletion between the check and this write leaves the row at another version.
    const changed = await tx.execute(
      sql`update local_credentials set salt=${salt},verifier=${key.toString('hex')},version=version+1
          where user_id=${session.user} and version=${stored.version}`
    );
    if (!changed.rowCount) throw new Denied(409);
    await tx.execute(sql`delete from login_sessions where user_id=${session.user} and id<>${session.id}`);
  });
}
