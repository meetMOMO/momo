import { sql } from 'drizzle-orm';
import { index, pgPolicy, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

// Only synthetic correlation IDs enter this queue. No message or model output columns.
const ownsRow = sql`owner_id = nullif(current_setting('ember.user_id', true), '')`;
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
    pgPolicy('own_probes', { to: 'ember_api', using: ownsRow, withCheck: ownsRow }),
    pgPolicy('consume_probes', { to: 'ember_worker', using: sql`true`, withCheck: sql`processed_at is not null` })
  ]
).enableRLS();

export * from './conversation-schema.js';
