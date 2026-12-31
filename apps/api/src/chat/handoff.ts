import { createHash, randomBytes } from 'node:crypto';
import type { HandoffCode } from '@meetmomo/momo-contract';
import type { Session } from './store.js';

// A signed-in phone lets another device of the same person in, such as their watch, without the password being typed
// again (MOMO-US-609). The phone gets a code, hands it over, and the other device trades it for a login of its own.
// Codes are in memory only and as digests, so a restart drops them. With several API instances one of them has to answer
// both requests.
export const handoffMs = 2 * 60_000;
const digest = (code: string) => createHash('sha256').update(code).digest('hex');

export function handoffs(now: () => number, capacity = 10_000) {
  const codes = new Map<string, { session: Session; until: number }>();
  return {
    give(session: Session): HandoffCode {
      const at = now();
      // One code per login: asking again makes the one before worthless.
      for (const [key, held] of codes) if (held.until <= at || held.session.id === session.id) codes.delete(key);
      if (codes.size >= capacity) codes.delete(codes.keys().next().value!);
      const code = randomBytes(32).toString('hex');
      codes.set(digest(code), { session, until: at + handoffMs });
      return { code, expires: new Date(at + handoffMs).toISOString() };
    },
    // Whose login gave it. Gone from here on, so that of two requests at once only one gets it. Whether that login still
    // holds is for the database to say.
    take(code: string): Session | undefined {
      const key = digest(code);
      const held = codes.get(key);
      codes.delete(key);
      return held && held.until > now() ? held.session : undefined;
    }
  };
}
