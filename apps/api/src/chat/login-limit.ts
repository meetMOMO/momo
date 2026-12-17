import { Denied } from './store.js';

// Slow down password guessing per account name. A name is blocked for the rest of the window once it has
// collected `max` failures. A success clears the count. State is process-local: with several API instances
// the effective limit is `max` per instance, so put an edge limiter in front before opening real accounts.
export function loginLimiter(now: () => number, max = 10, windowMs = 15 * 60_000, capacity = 10_000) {
  const failures = new Map<string, { count: number; since: number }>();
  const live = (key: string) => {
    const entry = failures.get(key);
    if (entry && now() - entry.since >= windowMs) {
      failures.delete(key);
      return undefined;
    }
    return entry;
  };
  return {
    // Throws before any credential work, so a blocked name also costs no password hashing.
    check(key: string) {
      if ((live(key)?.count ?? 0) >= max) throw new Denied(429);
    },
    fail(key: string) {
      const entry = live(key);
      if (entry) entry.count++;
      else {
        if (failures.size >= capacity) for (const [name] of failures) if (!live(name)) break;
        // Still full of live entries: drop the oldest so a flood of names cannot grow memory without bound.
        if (failures.size >= capacity) failures.delete(failures.keys().next().value!);
        failures.set(key, { count: 1, since: now() });
      }
    },
    clear(key: string) {
      failures.delete(key);
    }
  };
}
export type LoginLimiter = ReturnType<typeof loginLimiter>;
