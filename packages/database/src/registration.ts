import { sql } from 'drizzle-orm';
import type { EmergencyContact } from '@meetmomo/momo-contract/api';
import type { Database, Transaction } from './index.js';
import { iso } from './time.js';

// What an account was opened with on a server (MOMO-US-404).
export type Registration = {
  invitation: string;
  birthYear: number;
  contact: { name: string; phone: string };
};

export const signupOpen = async (db: Database) =>
  (await db.execute<{ open: boolean }>(sql`select signup_open() as open`)).rows[0]?.open === true;

// Whether people who work on Momo can read chats at the moment (MOMO-US-503).
export const staffCanRead = async (db: Database) =>
  (await db.execute<{ staff: boolean }>(sql`select staff_can_read() as staff`)).rows[0]?.staff === true;

// What a program runs with, for the console to show (MOMO-US-507). The caller leaves out every key and password.
export const reportSettings = (db: Database, settings: Record<string, unknown>) =>
  db.execute(sql`select report_settings(${JSON.stringify(settings)}::jsonb)`);

// Takes one use of an invitation, or nothing. It belongs in the transaction that creates the account.
export const redeemInvitation = async (tx: Transaction, code: string) =>
  (await tx.execute<{ id: string | null }>(sql`select redeem_invitation(${code}) as id`)).rows[0]?.id ?? undefined;

// Without `how` the account was opened by command. `open`: by anyone, without an invitation (D-41).
export async function recordRegistration(tx: Transaction, user: string, notice: string, how?: Registration | 'open') {
  const invited = how === 'open' ? undefined : how;
  await tx.execute(sql`insert into registrations(user_id,origin,invitation_id,birth_year,contact_name,contact_phone,notice_version)
    values (${user},${how === 'open' ? how : invited ? 'invited' : 'command'},${invited?.invitation ?? null},${invited?.birthYear ?? null},
      ${invited?.contact.name ?? null},${invited?.contact.phone ?? null},${notice})`);
}

// Which notice the account agreed to last. Accounts from before 0018 have no row and agreed to none.
export const agreedNotice = async (tx: Transaction, user: string) =>
  (await tx.execute<{ notice: string }>(sql`select notice_version as notice from registrations where user_id=${user}`))
    .rows[0]?.notice;

export async function agreeToNotice(tx: Transaction, user: string, notice: string) {
  await tx.execute(sql`insert into registrations(user_id,origin,notice_version) values (${user},'command',${notice})
    on conflict (user_id) do update set notice_version=excluded.notice_version,agreed_at=clock_timestamp()`);
}

// Whom staff may call in a crisis, as the person gave it. An account without one was never asked for it.
export async function emergencyContact(tx: Transaction, user: string): Promise<EmergencyContact | undefined> {
  const [row] = (
    await tx.execute<{ name: string; phone: string; changed_at: string | null; check: boolean }>(
      sql`select contact_name as name,contact_phone as phone,contact_changed_at as changed_at,contact_check as check
        from registrations where user_id=${user} and contact_name is not null`
    )
  ).rows;
  return row && { ...row, changed_at: iso(row.changed_at) };
}
// The same words again say that they still hold. The one before is not kept anywhere, so a file that names them goes too.
export async function replaceContact(tx: Transaction, user: string, { name, phone }: Registration['contact']) {
  const {
    rows: [row]
  } = await tx.execute<{
    replaced: boolean;
  }>(sql`update registrations r set contact_name=${name},contact_phone=${phone},contact_check=false,
    contact_changed_at=case when (r.contact_name,r.contact_phone) is distinct from (${name}::text,${phone}::text) then clock_timestamp() else r.contact_changed_at end
    from registrations was where r.user_id=${user} and was.user_id=r.user_id and r.contact_name is not null
    returning (was.contact_name,was.contact_phone) is distinct from (r.contact_name,r.contact_phone) as replaced`);
  if (row?.replaced)
    await tx.execute(
      sql`update exports set revoked_at=clock_timestamp(),body=null where user_id=${user} and revoked_at is null`
    );
  return !!row;
}

export async function exportRegistration(tx: Transaction) {
  const [row] = (
    await tx.execute<{
      origin: string;
      invitation_id: string | null;
      birth_year: number | null;
      contact_name: string | null;
      contact_phone: string | null;
      contact_changed_at: string | null;
      notice_version: string;
      agreed_at: string;
    }>(
      sql`select origin,invitation_id,birth_year,contact_name,contact_phone,contact_changed_at,notice_version,agreed_at from registrations limit 1`
    )
  ).rows;
  if (!row) return null;
  return {
    origin: row.origin,
    invitation: row.invitation_id,
    birth_year: row.birth_year,
    emergency_contact:
      row.contact_name === null
        ? null
        : { name: row.contact_name, phone: row.contact_phone, changed_at: iso(row.contact_changed_at) },
    notice_version: row.notice_version,
    agreed_at: new Date(row.agreed_at).toISOString()
  };
}
