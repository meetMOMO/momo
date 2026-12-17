import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { asUser, sql, type Database } from '@meetmomo/momo-database';
import { z } from 'zod';
import { Denied } from './store.js';

const derive = promisify(scrypt);
const credentials = z.strictObject({
  user: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_-]{1,32}$/),
  password: z
    .string()
    .min(8)
    .max(128)
    .refine(value => value.trim().length >= 8),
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
  const stored = register
    ? undefined
    : await asUser(
        db,
        user,
        async tx =>
          (
            await tx.execute<{ salt: string; verifier: string }>(
              sql`select salt,verifier from local_credentials where user_id=${user}`
            )
          ).rows[0]
      );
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
  return { user, timezone };
}
