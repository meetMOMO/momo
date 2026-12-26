import { sql } from 'drizzle-orm';
import { asUser, type Database, type Transaction } from './index.js';

// Outside services per region (MOMO-US-414, 511). The console writes them, and the chat service reads what is in use.
export type ProviderSettings = {
  company?: string;
  base_url: string;
  model?: string | null;
  voices?: string[] | null;
  daily?: number | null;
  // Opens with the chat service's own key only.
  sealed?: string;
  stored_in?: string[];
  computed_in?: string[];
};
export type SetUp = { id: string; step: string; adapter: string; settings: ProviderSettings };
export type ProviderConfig = {
  revision: number;
  regions: {
    code: string;
    name: string;
    stored_in: string[];
    computed_in: string[];
    phone: string | null;
    phone_checked: string | null;
    opened: boolean;
  }[];
  providers: SetUp[];
  routes: { region: string; step: string; providers: string[] }[];
};

export const providerRevision = async (db: Database) =>
  Number((await db.execute<{ n: string }>(sql`select provider_revision() as n`)).rows[0]!.n);
// Both in one short read, because it runs before every step of every account.
export const regionOf = (db: Database, user: string) =>
  asUser(db, user, async tx => {
    const [row] = (
      await tx.execute<{ revision: string; region: string | null }>(
        sql`select provider_revision() as revision,(select region from accounts where user_id=${user}) as region`
      )
    ).rows;
    return { revision: Number(row!.revision), region: row!.region ?? 'unknown' };
  });
export const providerConfig = async (db: Database) =>
  (await db.execute<{ config: ProviderConfig }>(sql`select provider_config() as config`)).rows[0]!.config;

export const takeProviderCheck = async (db: Database) =>
  (await db.execute<{ found: SetUp | null }>(sql`select take_provider_check() as found`)).rows[0]?.found ?? undefined;
export const finishProviderCheck = (db: Database, id: string, result: object) =>
  db.execute(sql`select finish_provider_check(${id}::uuid,${JSON.stringify(result)}::jsonb)`);

// Which region an invitation was made for. None means the server's own.
export const invitationRegion = async (tx: Transaction, invitation: string) =>
  (await tx.execute<{ region: string | null }>(sql`select invitation_region(${invitation}::uuid) as region`)).rows[0]
    ?.region ?? undefined;
