import { TransactionRollbackError, eq, sql, type InferSelectModel, type Table } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { probes, type accounts, type turns } from './schema.js';
import { errorCode, logger } from '@meetmomo/momo-probe/log';

export function connect(connectionString = process.env.DATABASE_URL, max = 4) {
  if (!connectionString) throw new Error('DATABASE_URL is required');
  const pool = new Pool({ connectionString, max, connectionTimeoutMillis: 1500, statement_timeout: 2000 });
  // pg also reports disconnects on idle clients, outside the request promise.
  pool.on('error', error => logger.warn('database_connection_lost', { error: errorCode(error) }));
  return drizzle(pool);
}

type Transaction = Parameters<Parameters<NodePgDatabase['transaction']>[0]>[0];
export function asUser<T>(db: NodePgDatabase, ownerId: string, work: (tx: Transaction) => Promise<T>) {
  return db.transaction(async tx => {
    await tx.execute(sql`select set_config('momo.user_id', ${ownerId}, true)`);
    return work(tx);
  });
}

// Drizzle's insert builder includes DEFAULT columns. Keep INSERT grants restricted to id and owner_id.
function insertProbe(tx: Transaction, ownerId: string, id: string) {
  return tx.execute(sql`insert into dev_outbox (id, owner_id) values (${id}, ${ownerId}) returning id`);
}

export function enqueue(db: NodePgDatabase, ownerId: string, id: string) {
  return asUser(db, ownerId, tx => insertProbe(tx, ownerId, id));
}

export async function completed(db: NodePgDatabase, ownerId: string, id: string) {
  const [row] = await asUser(db, ownerId, tx =>
    tx.select({ processedAt: probes.processedAt }).from(probes).where(eq(probes.id, id))
  );
  return Boolean(row?.processedAt);
}

// Synthetic acknowledgement only. Selection and completion are atomic, with no external side effect.
export async function consume(db: NodePgDatabase) {
  const result = await db.execute(sql`
    update dev_outbox set processed_at = clock_timestamp()
    where id = (
      select id from dev_outbox where processed_at is null
      order by created_at, id limit 1 for update skip locked
    ) returning id`);
  return result.rowCount === 1;
}

// Exercise the runtime role's real write path, then discard the probe even on success.
export async function checkDatabase(db: NodePgDatabase, role: 'api' | 'worker') {
  try {
    await db.transaction(async tx => {
      const result = await tx.execute(sql`select current_user as role`);
      if (result.rows[0]?.role !== `momo_${role}`) throw new Error('unexpected database role');
      if (role === 'api') {
        await tx.execute(sql`select set_config('momo.user_id', 'api-health', true)`);
        await insertProbe(tx, 'api-health', crypto.randomUUID());
      } else {
        const updated = await tx
          .update(probes)
          .set({ processedAt: new Date() })
          .where(eq(probes.ownerId, 'worker-health'))
          .returning({ id: probes.id });
        if (!updated.length) throw new Error('missing health marker');
      }
      tx.rollback();
    });
  } catch (error) {
    if (!(error instanceof TransactionRollbackError)) throw error;
  }
}

// Accounts with a claimable turn, oldest pending turn first. Only identifiers leave the database. The caller
// claims under each account's own RLS context, which rechecks the lease, versions and ordering.
export async function readyTurnUsers(db: NodePgDatabase, max: number) {
  const { rows } = await db.execute<{ user_id: string }>(
    sql`select u as user_id from ready_turn_users(${Math.max(0, Math.trunc(max))}) as u`
  );
  return rows.map(row => row.user_id);
}

// The shape `tx.execute` returns for `select *` and `returning *`: database column names, jsonb parsed, and
// timestamps as the text PostgreSQL sent (drizzle's node-postgres session keeps them unparsed). Derived from
// the table definitions, so a column added to a table changes the type and a query typed with it cannot
// silently disagree with the schema.
type RawValue<V> = V extends Date ? string : V;
export type Row<T extends Table> = {
  [K in keyof InferSelectModel<T, { dbColumnNames: true }>]: RawValue<InferSelectModel<T, { dbColumnNames: true }>[K]>;
};
export type AccountRow = Row<typeof accounts>;
export type TurnRow = Row<typeof turns>;

export { sql } from 'drizzle-orm';
export type { Transaction };
export type Database = ReturnType<typeof connect>;
export * from './budget.js';
export * from './candidates.js';
export * from './complaints.js';
export * from './minor.js';
export * from './feedback.js';
export * from './memory.js';
export * from './notes.js';
export * from './openings.js';
export * from './amend.js';
export * from './apple.js';
export * from './recall.js';
export * from './outbox.js';
export * from './privacy.js';
export * from './providers.js';
export * from './processor.js';
export * from './projection.js';
export * from './operations.js';
export * from './recovery.js';
export * from './registration.js';
export * from './understanding.js';
export * from './manual-people.js';
export * from './onboarding.js';
export * from './time.js';
