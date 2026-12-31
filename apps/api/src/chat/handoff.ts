import { createHash, randomBytes } from 'node:crypto';
import type { Voucher } from './store.js';

// A signed-in phone lets another device of the same person in, such as their watch, without the password being typed
// again (MOMO-US-609). The phone gets a code, hands it over, and the other device trades it for a login of its own.
// Codes are in memory only and as digests, so a restart drops them. With several API instances one of them has to answer
// both requests.
export const handoffMs = 2 * 60_000;
const digest = (code: string) => createHash('sha256').update(code).digest('hex');

// The login that asked for a code, and the number of the pair of tokens it got along with it.
export type Asker = { user: string; id: string; no: number };
export type Handoffs = ReturnType<typeof handoffs>;
export function handoffs(now: () => number, capacity = 10_000) {
  const codes = new Map<string, { by: Asker; until: number }>();
  const drop = (id: string) => {
    for (const [key, held] of codes) if (held.until <= now() || held.by.id === id) codes.delete(key);
  };
  return {
    give(by: Asker) {
      // One code per login: asking again makes the one before worthless.
      drop(by.id);
      if (codes.size >= capacity) codes.delete(codes.keys().next().value!);
      const code = randomBytes(32).toString('hex');
      const until = now() + handoffMs;
      codes.set(digest(code), { by, until });
      return { code, expires: new Date(until).toISOString() };
    },
    drop,
    // Whose login gave it. Whether that login still holds is for the database to say. Whoever opens the new login claims
    // the code while it holds the lock of the account, so that of two requests at once only one gets it.
    find(code: string): (Voucher & { user: string }) | undefined {
      const key = digest(code);
      const held = codes.get(key);
      if (!held || held.until <= now()) return;
      return { ...held.by, claim: () => codes.delete(key) };
    }
  };
}
