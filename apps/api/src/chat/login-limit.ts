import { isIPv4, isIPv6 } from 'node:net';
import { Denied } from './store.js';

// Slow down guessing. A key is blocked for the rest of the window once it has collected `max` guesses without a success,
// which clears the count. For passwords the key is the account name with the source, so that somebody else's guesses
// never lock the owner out, and the source alone has a wider budget for all names together (MOMO-US-404). Nothing in
// front of the server counts them as well. State is process-local: with several API processes each would allow `max`.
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

// Who sent a request, as the proxy in front of a server saw it. The proxy replaces whatever the request claims, so the
// last entry is its own. A home or a phone gets a whole block of IPv6 addresses, and counts as one source.
export function sourceOf(forwarded: string | undefined) {
  const address = forwarded?.split(',').at(-1)?.trim().toLowerCase() ?? '';
  if (isIPv4(address)) return address;
  if (!isIPv6(address)) return 'unknown';
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(address)?.[1];
  if (mapped) return mapped;
  const [head = '', tail] = address.split('%')[0]!.split('::');
  const left = head.split(':').filter(Boolean);
  const right = tail?.split(':').filter(Boolean) ?? [];
  const groups =
    tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return groups
    .slice(0, 4)
    .map(group => parseInt(group, 16).toString(16))
    .join(':');
}
