import { isIPv4, isIPv6 } from 'node:net';

// What keeps one sender from taking a server for itself, for the chat and for the console. All of it is process-local:
// with several processes each would allow as much. `refuse` throws what the service answers with.

// Slow down guessing. A key is blocked for the rest of the window once it has collected `max` guesses without a success,
// which clears the count.
export function guessLimiter(
  refuse: () => never,
  now: () => number,
  max = 10,
  windowMs = 15 * 60_000,
  capacity = 10_000
) {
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
      if ((entry?.count ?? 0) >= max) refuse();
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
export type GuessLimiter = ReturnType<typeof guessLimiter>;

// Who sent a request, as the proxy in front of a server saw it. The proxy replaces whatever the request claims, so the
// last entry is its own. A home or a phone gets a whole block of IPv6 addresses, and counts as one source. `groups`: how
// many of the eight parts of such an address count. With 3 it is what a provider gives to one customer at most, and a
// few who share a mobile network can count as one.
export function sourceOf(forwarded: string | undefined, groups = 4) {
  const address = forwarded?.split(',').at(-1)?.trim().toLowerCase() ?? '';
  if (isIPv4(address)) return address;
  if (!isIPv6(address)) return 'unknown';
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(address)?.[1];
  if (mapped) return mapped;
  const [head = '', tail] = address.split('%')[0]!.split('::');
  const left = head.split(':').filter(Boolean);
  const right = tail?.split(':').filter(Boolean) ?? [];
  const all =
    tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return all
    .slice(0, groups)
    .map(group => parseInt(group, 16).toString(16))
    .join(':');
}

// At most `width` pieces of work of one key run at once. `room` more wait for their turn, in the order they came, and hold
// nothing meanwhile: no connection to the database and no thread. So whoever sends a lot at once waits for themselves
// and not everybody else for them, and an ordinary page never notices.
export function lanes(refuse: () => never, width: number, room: number) {
  const busy = new Map<string, { running: number; waiting: (() => void)[] }>();
  return async function run<T>(key: string, work: () => Promise<T>): Promise<T> {
    let lane = busy.get(key);
    if (!lane) busy.set(key, (lane = { running: 0, waiting: [] }));
    if (lane.running < width) lane.running++;
    else {
      if (lane.waiting.length >= room) refuse();
      await new Promise<void>(resolve => lane.waiting.push(resolve));
    }
    try {
      return await work();
    } finally {
      // The place goes to the next one, so nobody who came later takes it.
      const next = lane.waiting.shift();
      if (next) next();
      else if (--lane.running === 0) busy.delete(key);
    }
  };
}

// Places that are kept for as long as something stays open: `each` for one key and `all` together. What is given back is the
// way to leave, which may be called more than once.
export function seats(refuse: () => never, each: number, all: number) {
  const taken = new Map<string, number>();
  let total = 0;
  return (key: string) => {
    const own = taken.get(key) ?? 0;
    if (own >= each || total >= all) refuse();
    taken.set(key, own + 1);
    total++;
    let left = false;
    return () => {
      if (left) return;
      left = true;
      total--;
      const rest = taken.get(key)! - 1;
      if (rest) taken.set(key, rest);
      else taken.delete(key);
    };
  };
}
