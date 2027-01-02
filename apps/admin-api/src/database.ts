import { sql, type Database } from '@meetmomo/momo-database';

// The console can do nothing in the database but call the functions of the `admin` schema. Each finds out from the token
// who is asking and writes the record itself (MOMO-US-501), so no request here can claim to be somebody.
type Value = string | number | boolean | null | undefined | string[];
// PostgreSQL has to know what an array holds.
const literal = (value: Value) =>
  Array.isArray(value)
    ? sql`array[${sql.join(
        value.map(item => sql`${item}`),
        sql`,`
      )}]::text[]`
    : sql`${value ?? null}`;

export class Refusal extends Error {
  // `code` is one word for the page, which turns it into a sentence.
  constructor(
    readonly status: 400 | 401 | 403 | 404 | 409 | 410 | 429 | 503,
    readonly code = 'refused'
  ) {
    super(code);
  }
}
const statuses = [400, 401, 403, 404, 409, 410] as const;
// `admin.refuse` puts the status into the error code.
function refusal(error: unknown) {
  const cause = error instanceof Error && error.cause ? error.cause : error;
  const { code, message } = (cause ?? {}) as { code?: unknown; message?: unknown };
  const status = statuses.find(status => code === `M0${status}`);
  return status && new Refusal(status, /^[a-z_]{3,32}$/.test(String(message)) ? String(message) : undefined);
}

export async function call<T>(db: Pick<Database, 'execute'>, name: string, ...values: Value[]): Promise<T> {
  const parameters = sql.join(values.map(literal), sql`,`);
  try {
    const { rows } = await db.execute<{ result: T }>(
      sql`select admin.${sql.identifier(name)}(${parameters}) as result`
    );
    return rows[0]!.result;
  } catch (error) {
    throw refusal(error) ?? error;
  }
}

// Stopping a service that reads aloud, or starting it again, also ends the agreement of everybody it read to
// (MOMO-US-511). With thousands of them, or one whose account is busy, that takes longer than the usual two seconds, and
// a stop must not fail over it.
const long = new Set(['disable_provider', 'enable_provider']);
export function callAs<T>(db: Database, token: string, name: string, ...values: Value[]): Promise<T> {
  if (!long.has(name)) return call(db, name, token, ...values);
  return db.transaction(async tx => {
    await tx.execute(sql`set local statement_timeout='20s'`);
    return call<T>(tx, name, token, ...values);
  });
}

export const consoleRole = 'momo_console';
export const currentRole = async (db: Database) =>
  (await db.execute<{ role: string }>(sql`select current_user as role`)).rows[0]!.role;
