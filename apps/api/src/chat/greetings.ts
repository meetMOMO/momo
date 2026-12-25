import type { InboxItem } from '@meetmomo/momo-contract';
import { asUser, iso, sql, finishAttempt, reserve, type Transaction } from '@meetmomo/momo-database';
import { lockAccount, Denied, type Account } from './store.js';
import { safetyOf, type Engine } from './engine.js';

const hour = 3600000;
const policy = 'inbox-1';
const message = '嗨，最近过得怎么样？想聊的时候，随时可以来坐坐。';
export function localWindow(zone: string | null, now: Date) {
  if (!zone) return false;
  try {
    const local = Number(
      new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', hourCycle: 'h23' }).format(now)
    );
    return local >= 9 && local < 20;
  } catch {
    return false;
  }
}
export async function greetingConsent(tx: Transaction, a: Account, allowed: boolean, zone: string | null, at: Date) {
  if (zone)
    try {
      new Intl.DateTimeFormat('en-GB', { timeZone: zone });
    } catch {
      throw new Denied(409);
    }
  if (a.greeting === allowed && a.timezone === zone) return;
  await tx.execute(sql`update accounts set greeting=${allowed},timezone=${zone},greeting_version=greeting_version+1,
 greeting_start=case when ${allowed} and not greeting then ${at}::timestamptz else greeting_start end where user_id=${a.user_id}`);
  await tx.execute(
    sql`update greetings set hidden_at=${at},body=null where user_id=${a.user_id} and hidden_at is null and (sent_at is null or (${!allowed} and read_at is null))`
  );
}
async function eligible(tx: Transaction, a: Account, at: Date) {
  if (!(await tx.execute(sql`select 1 where channel_available('greeting')`)).rowCount) return false;
  if (!a.greeting || a.paused_at || a.minor_at || a.suspended_at || !a.last_input || !localWindow(a.timezone, at))
    return false;
  if (+at - Math.max(Date.parse(a.last_input), Date.parse(a.greeting_start ?? a.last_input)) < 48 * hour) return false;
  const [history] = (
    await tx.execute<{
      quota: number;
      unanswered: boolean;
    }>(sql`select count(*) filter(where sent_at>${new Date(+at - 7 * 24 * hour)})::int quota,
 coalesce(bool_or(source_no>=${a.source_no}),false) unanswered from greetings where sent_at is not null`)
  ).rows;
  return !!history && !history.unanswered && history.quota < 2;
}
export async function inbox(tx: Transaction) {
  return (
    await tx.execute<InboxItem>(
      sql`select id,body,sent_at,read_at from greetings where channel_available('greeting') and sent_at is not null and hidden_at is null and body is not null order by sent_at desc`
    )
  ).rows.map(item => ({ ...item, sent_at: iso(item.sent_at), read_at: iso(item.read_at) }));
}
// The pending record holds no draft. A single durable slot per silence period also survives policy changes.
export async function greet(engine: Engine, user: string, beforeCommit?: () => Promise<void>) {
  if (!engine.channels.greeting || engine.admit(user) !== true) return false;
  const slot = await asUser(engine.db, user, async tx => {
    const a = await lockAccount(tx, user);
    const at = engine.clock();
    if (!(await eligible(tx, a, at))) return;
    const [item] = (
      await tx.execute<{
        id: string;
      }>(sql`insert into greetings(user_id,source_no,consent_version,data_version,policy,created_at)
    values(${user},${a.source_no},${a.greeting_version},${a.data_version},${policy},${at}) on conflict do nothing returning id`)
    ).rows;
    if (!item) return;
    const attempt = await reserve(tx, user, `${item.id}/greeting`, 'greeting', policy, 1, engine.budget, at);
    if (typeof attempt === 'string') {
      await tx.execute(sql`update greetings set hidden_at=${at} where id=${item.id}`);
      return;
    }
    return { id: item.id, attempt, at };
  });
  if (!slot) return false;
  async function current(tx: Transaction) {
    const a = await lockAccount(tx, user);
    const now = engine.clock();
    return (
      engine.channels.greeting &&
      engine.admit(user) === true &&
      +now - +slot!.at < 60000 &&
      (await eligible(tx, a, now)) &&
      !!(
        await tx.execute(
          sql`select 1 from greetings where id=${slot!.id} and hidden_at is null and sent_at is null and consent_version=${a.greeting_version} and source_no=${a.source_no} and data_version=${a.data_version}`
        )
      ).rowCount
    );
  }
  const signal = AbortSignal.timeout(engine.timeoutMs);
  const call = await asUser(engine.db, user, async tx => {
    if (!(await current(tx))) return;
    const review = Promise.race([
      safetyOf(engine).review(message, slot.attempt.id, signal),
      new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
    ]).catch(() => null);
    return { review };
  });
  const result = await call?.review;
  await finishAttempt(
    engine.db,
    slot.attempt,
    !call ? 'cancelled' : signal.aborted ? 'unknown' : result === null ? 'failed' : 'success'
  );
  if (result) await beforeCommit?.();
  return asUser(engine.db, user, async tx => {
    if (result && (await current(tx))) {
      return !!(
        await tx.execute(
          sql`update greetings set sent_at=${engine.clock()},body=${message} where id=${slot.id} and hidden_at is null and sent_at is null`
        )
      ).rowCount;
    }
    await tx.execute(
      sql`update greetings set hidden_at=${engine.clock()},body=null where id=${slot.id} and sent_at is null`
    );
    return false;
  }).catch((error: unknown) => {
    if (error instanceof Denied) return false;
    throw error;
  });
}
