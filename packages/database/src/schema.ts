import { sql } from 'drizzle-orm';
import { check, index, pgPolicy, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

// Only synthetic correlation IDs enter this queue. No message or model output columns.
const ownsRow = sql`owner_id = nullif(current_setting('momo.user_id', true), '')`;
export const probes = pgTable(
  'dev_outbox',
  {
    id: uuid().primaryKey().defaultRandom(),
    ownerId: text('owner_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp('processed_at', { withTimezone: true })
  },
  t => [
    index('dev_pending')
      .on(t.createdAt)
      .where(sql`${t.processedAt} is null`),
    pgPolicy('own_probes', { to: 'momo_api', using: ownsRow, withCheck: ownsRow }),
    pgPolicy('consume_probes', { to: 'momo_worker', using: sql`true`, withCheck: sql`processed_at is not null` })
  ]
).enableRLS();

// The oldest phone app that may still be used (MOMO-US-602). The operator writes it, `momo_api` only reads it. It says
// nothing about anyone, so it has no owner.
export const appVersions = pgTable(
  'app_versions',
  {
    platform: text().primaryKey(),
    minimum: text().notNull(),
    changed: timestamp('changed_at', { withTimezone: true }).notNull().defaultNow()
  },
  t => [
    check('app_platform', sql`${t.platform} in ('ios','android')`),
    check('app_minimum', sql`${t.minimum} ~ '^[0-9]{1,4}(\\.[0-9]{1,4}){2}$'`)
  ]
);

export * from './conversation-schema.js';
