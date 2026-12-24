import { Failure, type Client } from './client.ts';

// What changed somewhere, read as it comes (MOMO-US-604). Never what it says: whoever is told reads again.
export type Marks = { settings: string; conversations: string; data: number };
export type News = { type: 'change'; revision: number } | { type: 'account'; marks: Marks };

export function eventReader(tell: (event: string, data: string) => void) {
  let rest = '';
  return (text: string) => {
    const parts = (rest + text).split('\n\n');
    rest = parts.pop()!;
    for (const part of parts) {
      const field = (name: string) => new RegExp(`^${name}: ?(.*)$`, 'm').exec(part)?.[1];
      const [event, data] = [field('event'), field('data')];
      if (event && data !== undefined) tell(event, data);
    }
  };
}

const waits = [500, 1000, 2000, 5000, 10_000];
// The server writes at least every 15 seconds.
const deadMs = 40_000;
// Stays connected until it is stopped. `online` says whether it is right now.
export function follow(
  client: Client,
  path: string,
  {
    news,
    online,
    failed
  }: { news: (news: News) => void; online: (yes: boolean) => void; failed: (error: Failure) => void }
) {
  const stop = new AbortController();
  const { signal } = stop;
  let misses = 0;
  void (async () => {
    while (!signal.aborted) {
      const attempt = new AbortController();
      const end = () => attempt.abort();
      signal.addEventListener('abort', end, { once: true });
      let dead: ReturnType<typeof setTimeout> | undefined;
      try {
        const { body } = await client.request('GET', path, undefined, attempt.signal);
        if (!body) throw new Error('no stream');
        const read = eventReader((event, data) => {
          if (signal.aborted) return;
          if (event === 'unavailable') throw new Error('unavailable');
          const value = JSON.parse(data);
          misses = 0;
          online(true);
          if (event === 'change') news({ type: 'change', revision: value.revision });
          else if (event === 'account') news({ type: 'account', marks: value });
        });
        const reader = body.getReader();
        const decoder = new TextDecoder();
        for (;;) {
          clearTimeout(dead);
          dead = setTimeout(end, deadMs);
          const { done, value } = await reader.read();
          if (done || signal.aborted) break;
          read(decoder.decode(value, { stream: true }));
        }
      } catch (error) {
        if (signal.aborted) return;
        // Gone for good, unlike a lost connection.
        if (error instanceof Failure && !error.retry) return failed(error);
      } finally {
        clearTimeout(dead);
        signal.removeEventListener('abort', end);
        end();
      }
      if (signal.aborted) return;
      online(false);
      await new Promise(resolve => {
        const timer = setTimeout(resolve, waits[Math.min(misses++, waits.length - 1)]);
        signal.addEventListener('abort', () => (clearTimeout(timer), resolve(undefined)), { once: true });
      });
    }
  })();
  return () => stop.abort();
}
