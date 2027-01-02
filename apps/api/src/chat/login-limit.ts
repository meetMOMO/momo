import { guessLimiter, type GuessLimiter } from '@meetmomo/momo-probe/limit';
import { Denied } from './store.js';

export { sourceOf } from '@meetmomo/momo-probe/limit';

// For passwords the key is the account name with the source, so that somebody else's guesses never lock the owner out, and
// the source alone has a wider budget for all names together (MOMO-US-404). Nothing in front of the server counts them
// as well.
export const loginLimiter = (now: () => number, max?: number, windowMs?: number, capacity?: number) =>
  guessLimiter(
    () => {
      throw new Denied(429);
    },
    now,
    max,
    windowMs,
    capacity
  );
export type LoginLimiter = GuessLimiter;
