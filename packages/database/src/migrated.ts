import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { connect, type Database } from './index.js';

// `drizzle-kit migrate` can end well without having done everything: a migration dated earlier than the last one applied
// is skipped in silence. A deployment asks here instead of believing it (MOMO-US-402).
export async function missingMigrations(db: Database, folder: string) {
  const files = readMigrationFiles({ migrationsFolder: folder });
  const { rows } = await db.execute<{ hash: string }>(sql`select hash from drizzle.__drizzle_migrations`);
  const applied = new Set(rows.map(row => row.hash));
  return { total: files.length, missing: files.filter(file => !applied.has(file.hash)).length };
}

if (import.meta.main) {
  const db = connect(process.env.DATABASE_URL, 1);
  try {
    const { total, missing } = await missingMigrations(db, fileURLToPath(new URL('../drizzle', import.meta.url)));
    if (missing) {
      console.error(`${total} 条迁移里有 ${missing} 条没有生效`);
      process.exitCode = 1;
    } else console.log(`${total} 条迁移全部生效`);
  } finally {
    await db.$client.end();
  }
}
