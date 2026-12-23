import { Denied } from './store.js';

// Slow down password guessing per account name. A name is blocked for the rest of the window once it has
// collected `max` guesses without a success, which clears the count. State is process-local: with several API instances
// the effective limit is `max` per instance, so put an edge limiter in front before opening real accounts.
export function loginLimiter(now: () => number, max = 10, windowMs = 15 * 60_000, capacity = 10_000) {
  const guesses = new Map<string, { count: number; since: number }>();
  const live = (key: string) => {
    const entry = guesses.get(key);
    if (entry && now() - entry.since >= windowMs) {
      guesses.delete(key);
      return undefined;
    }
    return entry;
  };
  return {
    // Counts the guess before any credential work. Guesses sent together would otherwise all pass while none of them
    // has failed yet, and a blocked name costs no password hashing.
    take(key: string) {
      const entry = live(key);
      if ((entry?.count ?? 0) >= max) throw new Denied(429);
      if (entry) entry.count++;
      else {
        if (guesses.size >= capacity) for (const [name] of guesses) if (!live(name)) break;
        // Still full of live entries: drop the oldest so a flood of names cannot grow memory without bound.
        if (guesses.size >= capacity) guesses.delete(guesses.keys().next().value!);
        guesses.set(key, { count: 1, since: now() });
      }
    },
    // It was not a guess after all: a malformed request, a closed registration or an outage.
    release(key: string) {
      const entry = live(key);
      if (entry && --entry.count <= 0) guesses.delete(key);
    },
    clear(key: string) {
      guesses.delete(key);
    }
  };
}
export type LoginLimiter = ReturnType<typeof loginLimiter>;
