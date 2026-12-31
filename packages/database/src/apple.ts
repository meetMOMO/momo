import { sql } from 'drizzle-orm';
import type { Database, Transaction } from './index.js';

// Who signs in with Apple (MOMO-US-615). Kept is the number Apple gives a person for our apps, and no token of Apple's.

// The one question that is asked before it is known whose account it is, so it goes through a function that answers
// nothing else.
export const appleAccount = async (db: Database, subject: string) =>
  (await db.execute<{ account: string | null }>(sql`select apple_account(${subject}) as account`)).rows[0]?.account ??
  undefined;

// `false`: this Apple account already has an account here.
export const rememberApple = async (tx: Transaction, user: string, subject: string) =>
  !!(
    await tx.execute(
      sql`insert into apple_identities(user_id,subject) values (${user},${subject}) on conflict (subject) do nothing`
    )
  ).rowCount;

export const appleSubject = async (tx: Transaction, user: string) =>
  (await tx.execute<{ subject: string }>(sql`select subject from apple_identities where user_id=${user}`)).rows[0]
    ?.subject;

export async function exportApple(tx: Transaction) {
  const [row] = (await tx.execute<{ linked_at: string }>(sql`select linked_at from apple_identities limit 1`)).rows;
  return row ? { linked_at: new Date(row.linked_at).toISOString() } : null;
}

// What an account can be opened with. The phone leaves out the pages about a password when there is none.
export async function signInWays(tx: Transaction, user: string) {
  const [row] = (
    await tx.execute<{ password: boolean; apple: boolean }>(
      sql`select exists(select 1 from local_credentials where user_id=${user}) as password,
        exists(select 1 from apple_identities where user_id=${user}) as apple`
    )
  ).rows;
  return (['password', 'apple'] as const).filter(way => row?.[way]);
}
