import { knownZone, openingPolicy, reviewVerdict } from '@meetmomo/momo-core';
import {
  asUser,
  claimOpening,
  dropOpening,
  finishAttempt,
  openingHolds,
  openingUsers,
  reserve,
  showOpening,
  sql,
  withdrawOpenings,
  type Refusal,
  type Transaction
} from '@meetmomo/momo-database';
import { errorCode, logger } from '@meetmomo/momo-probe/log';
import { safetyOf, type Engine } from './engine.js';
import { engineOf } from './places.js';
import { Denied, lockAccount, type Account } from './store.js';

// MOMO-US-308: Momo speaks first, once, about a plan that is over. When and what are rules (packages/core), what may be
// shown is decided under the account lock (packages/database). This file only takes one account through it.
const checkMs = 60_000;

// The user's own switch. Their clock is needed to know when it is day there.
export async function openingConsent(tx: Transaction, a: Account, allowed: boolean, zone: string | null, at: Date) {
  if (zone && !knownZone(zone)) throw new Denied(409);
  if (a.greeting === allowed && a.timezone === zone && !a.greeting_quieted_at) return;
  await tx.execute(sql`update accounts set greeting=${allowed},timezone=${zone},greeting_version=greeting_version+1,greeting_quieted_at=null,
    greeting_start=case when ${allowed} and not greeting then ${at}::timestamptz else greeting_start end where user_id=${a.user_id}`);
  // Off takes the question on the page with it, and on again does not bring it back. Another clock only stops the one
  // that is about to appear.
  if (!allowed) await withdrawOpenings(tx, a.user_id);
  else
    await tx.execute(
      sql`update greetings set hidden_at=${at},body=null,result='changed' where user_id=${a.user_id} and hidden_at is null and sent_at is null`
    );
}

// True when a question has appeared. Anything that does not hold drops it, and nothing tries again with other words.
export async function speakFirst(base: Engine, user: string, beforeCommit?: () => Promise<void>) {
  const engine = await engineOf(base, user);
  // `closed`: nobody writes replies for this region, so nobody could answer either (MOMO-US-414).
  if (!engine.channels.greeting || engine.closed || engine.admit(user) !== true) return false;
  const drop = (id: string, why: Refusal) => asUser(engine.db, user, tx => dropOpening(tx, id, why, engine.clock()));
  const claimed = await asUser(engine.db, user, async tx => {
    const a = await lockAccount(tx, user);
    const at = engine.clock();
    const claim = await claimOpening(tx, a, openingPolicy, at);
    // Without checks the server is for invented accounts only (D-22), and the answers are not reviewed there either.
    if (!claim || engine.unchecked) return claim && { claim };
    const attempt = await reserve(tx, user, `${claim.id}/greeting`, 'greeting', openingPolicy, 1, engine.budget, at);
    if (typeof attempt !== 'string') return { claim, attempt };
    await dropOpening(tx, claim.id, 'budget', at);
  });
  if (!claimed) return false;
  const { claim, attempt } = claimed;
  const late = () => +engine.clock() - +claim.at >= checkMs;
  if (attempt) {
    const signal = AbortSignal.timeout(engine.timeoutMs);
    const holds = await asUser(engine.db, user, async tx =>
      openingHolds(tx, await lockAccount(tx, user), claim, engine.clock())
    );
    const verdict = holds
      ? await Promise.race([
          safetyOf(engine).review(claim.text, attempt.id, signal),
          new Promise<never>((_, reject) =>
            signal.addEventListener('abort', () => reject(signal.reason), { once: true })
          )
        ]).then(reviewVerdict, () => null)
      : undefined;
    await finishAttempt(
      engine.db,
      attempt,
      !holds ? 'cancelled' : signal.aborted ? 'unknown' : verdict === null ? 'failed' : 'success'
    );
    if (!verdict?.approved) {
      await drop(claim.id, !holds ? 'changed' : verdict === null ? 'fault' : 'review');
      return false;
    }
  }
  await beforeCommit?.();
  return asUser(engine.db, user, async tx => {
    const a = await lockAccount(tx, user);
    const at = engine.clock();
    if (engine.channels.greeting && engine.admit(user) === true && !late() && (await openingHolds(tx, a, claim, at)))
      return showOpening(tx, a, claim, at);
    await dropOpening(tx, claim.id, 'changed', at);
    return false;
  });
}

// Once a minute, one account after the other: there is at most one question a day for each, and nothing is lost by
// waiting. Several servers may do this at once. The account lock and one row per plan leave one question.
export function startOpenings(engine: Engine) {
  let running = false;
  const round = async () => {
    if (running || !engine.channels.greeting) return;
    running = true;
    try {
      for (const user of await openingUsers(engine.db, engine.clock())) {
        if (engine.admit(user) !== true) continue;
        // One account that fails does not keep the others waiting. Nothing about the plan is written to the log.
        await speakFirst(engine, user).catch((error: unknown) => {
          if (!(error instanceof Denied)) logger.warn('speak_first_failed', { error: errorCode(error) });
        });
      }
    } catch (error) {
      logger.warn('speak_first_failed', { error: errorCode(error) });
    } finally {
      running = false;
    }
  };
  return setInterval(() => void round(), checkMs);
}
