import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { VoiceService } from '@meetmomo/momo-contract';
import { asUser, type Database, type Transaction } from './index.js';

export type Purpose = 'screen' | 'generation' | 'review' | 'memory' | 'greeting' | 'speech' | 'transcription';
export type Budget = { timezone: string; total: number; user: number; features: Record<Purpose, number> };
export type Attempt = { id: string; user: string; day: string; purpose: Purpose; estimate: number };
// `blocked`: an outside service refused the content. `cancelled`: it never left. `unknown`: it may have been charged.
export type Outcome = 'success' | 'failed' | 'blocked' | 'cancelled' | 'unknown';

export function budgetDay(time: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(time);
  return ['year', 'month', 'day'].map(key => parts.find(part => part.type === key)!.value).join('-');
}
function scopes(user: string, purpose: Purpose) {
  return ['total', `feature/${purpose}`, `user/${createHash('sha256').update(user).digest('hex')}`];
}

// Every reservation and settlement locks the global row first. A denied attempt leaves all balances unchanged.
export async function reserve(
  tx: Transaction,
  user: string,
  operation: string,
  purpose: Purpose,
  version: string,
  estimate: number,
  limits: Budget,
  at: Date
) {
  const day = budgetDay(at, limits.timezone);
  const amounts = [limits.total, limits.features[purpose], limits.user];
  if (!Number.isSafeInteger(estimate) || estimate <= 0 || amounts.some(n => !Number.isSafeInteger(n) || n < 0))
    throw new Error('invalid cost policy');
  const keys = scopes(user, purpose);
  // Serialized by account lock in the caller, including across budget days.
  const prior = await tx.execute(
    sql`select 1 from call_attempts where user_id=${user} and operation=${operation} and outcome in ('started','unknown') and receipt is null`
  );
  if (prior.rowCount) return 'unresolved';
  await tx.execute(sql`insert into daily_usage(day,scope) values (${day},'total') on conflict do nothing`);
  await tx.execute(sql`select units from daily_usage where day=${day} and scope='total' for update`);
  const usage = await tx.execute<{ scope: string; units: number }>(
    sql`select scope,units from daily_usage where day=${day} and scope in (${sql.join(
      keys.map(key => sql`${key}`),
      sql`,`
    )})`
  );
  if (keys.some((key, i) => (usage.rows.find(row => row.scope === key)?.units ?? 0) + estimate > amounts[i]!))
    return 'exhausted';
  for (const key of keys)
    await tx.execute(
      sql`insert into daily_usage(day,scope,units) values (${day},${key},${estimate}) on conflict(day,scope) do update set units=daily_usage.units+excluded.units`
    );
  const id = crypto.randomUUID();
  await tx.execute(sql`insert into call_attempts(id,user_id,operation,purpose,version,reserved_at,timezone,day,estimate,outcome)
    values(${id},${user},${operation},${purpose},${version},${at},${limits.timezone},${day},${estimate},'started')`);
  return { id, user, day, purpose, estimate } satisfies Attempt;
}

export function finishAttempt(db: Database, a: Attempt, outcome: Outcome, tokens?: { input: number; output: number }) {
  return asUser(db, a.user, tx =>
    tx.execute(sql`update call_attempts set outcome=${outcome}, amount=${outcome === 'unknown' ? null : a.estimate},
    input_tokens=${tokens?.input ?? null},output_tokens=${tokens?.output ?? null}
    where id=${a.id} and outcome='started' and receipt is null`)
  );
}

// Reading aloud through an outside service is paid by the character (MOMO-US-406). Each service has one daily limit for
// the whole server, and none takes from the calls a chat needs. The usage row serializes simultaneous requests.
const characterScope = (service: VoiceService) =>
  service === 'minimax' ? 'characters/speech' : `characters/speech/${service}`;
export type SpeechAttempt = { id: string; user: string; day: string; service: VoiceService; characters: number };
export async function reserveSpeech(
  tx: Transaction,
  user: string,
  service: VoiceService,
  operation: string,
  version: string,
  characters: number,
  limit: number,
  timezone: string,
  at: Date
) {
  const day = budgetDay(at, timezone);
  const scope = characterScope(service);
  if (!Number.isSafeInteger(characters) || characters <= 0) throw new Error('invalid speech estimate');
  await tx.execute(sql`insert into daily_usage(day,scope) values (${day},${scope}) on conflict(day,scope) do nothing`);
  const taken = await tx.execute(sql`update daily_usage set units=units+${characters}
    where day=${day} and scope=${scope} and units+${characters}<=${limit}`);
  if (!taken.rowCount) return 'exhausted';
  const id = crypto.randomUUID();
  await tx.execute(sql`insert into call_attempts(id,user_id,operation,purpose,version,reserved_at,timezone,day,estimate,outcome)
    values(${id},${user},${operation},'speech',${version},${at},${timezone},${day},1,'started')`);
  return { id, user, day, service, characters } satisfies SpeechAttempt;
}
// Once. What the service billed replaces the estimate. An unknown amount leaves the estimate counted.
export function finishSpeech(db: Database, a: SpeechAttempt, outcome: Outcome, characters?: number) {
  return asUser(db, a.user, async tx => {
    const settled =
      await tx.execute(sql`update call_attempts set outcome=${outcome},amount=${outcome === 'unknown' ? null : 1},
      characters=${characters ?? null} where id=${a.id} and outcome='started'`);
    if (settled.rowCount && characters !== undefined)
      await tx.execute(sql`update daily_usage set units=greatest(units+${characters - a.characters},0)
        where day=${a.day} and scope=${characterScope(a.service)}`);
  });
}

// Process a verified billing receipt against the original date. No incoming date, scope or rate is trusted.
export function settle(db: Database, user: string, id: string, receipt: string, amount: number) {
  if (!Number.isSafeInteger(amount) || amount < 0 || !receipt) throw new Error('invalid receipt');
  return asUser(db, user, async tx => {
    const [a] = (
      await tx.execute<{ day: string; purpose: Purpose; estimate: number }>(
        sql`select day,purpose,estimate from call_attempts where id=${id} and user_id=${user} and receipt is null for update`
      )
    ).rows;
    if (!a) return false;
    for (const scope of scopes(user, a.purpose))
      await tx.execute(
        sql`update daily_usage set units=units+${amount - a.estimate} where day=${a.day} and scope=${scope}`
      );
    await tx.execute(
      sql`update call_attempts set receipt=${receipt},amount=${amount},outcome=case when outcome='started' then 'unknown' else outcome end where id=${id}`
    );
    return true;
  });
}

// The server profile, provisional (暂定) until the owner sets the limits. A message takes three calls, so an account gets
// about 500 messages a day and the whole server about 10,000. A recording transcribed outside takes one
// more, at most 90 seconds each (D-23). A question Momo asks first takes one review (MOMO-US-308). Steps a server does not run
// yet get nothing.
export const serverBudget: Budget = {
  timezone: 'Asia/Shanghai',
  user: 1500,
  total: 30000,
  features: {
    screen: 10000,
    generation: 10000,
    review: 10000,
    memory: 0,
    greeting: 1000,
    speech: 0,
    transcription: 5000
  }
};
// Integer units for the local receiver. Real routes require their own upper bounds and approval.
export const syntheticBudget: Budget = {
  timezone: 'Asia/Shanghai',
  user: 10000,
  total: 100000,
  features: {
    screen: 40000,
    generation: 60000,
    review: 40000,
    memory: 20000,
    greeting: 5000,
    speech: 5000,
    transcription: 0
  }
};
