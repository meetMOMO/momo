import { afterEach, beforeEach, expect, test, vi } from 'vitest';

// MOMO-US-001 AC11: how often the page asks a server that gives no clear answer. The network is a stand-in.
vi.stubGlobal('window', Object.assign(new EventTarget(), { location: { pathname: '/local' } }));
const { keepAsking } = await import('../src/chat-api.ts');

let asked: number[];
let answer: () => Response;
beforeEach(() => {
  vi.useFakeTimers();
  asked = [];
  const start = Date.now();
  vi.stubGlobal('fetch', async (_: string, { signal }: RequestInit) => {
    signal!.throwIfAborted();
    asked.push((Date.now() - start) / 1000);
    return answer();
  });
});
afterEach(() => void vi.useRealTimers());
const busy = () => Response.json({ error: 'unavailable' }, { status: 503 });

test('001.11 · 连不上时隔得越来越久才再问，最久二十秒，离开页面就不问了', async () => {
  answer = busy;
  const page = new AbortController();
  let missed = 0;
  const waiting = keepAsking('/conversations', page.signal, () => missed++).catch((error: Error) => error.name);
  await vi.advanceTimersByTimeAsync(120_000);
  const pauses = asked.slice(1).map((at, i) => at - asked[i]!);
  expect(pauses[0]).toBeLessThan(1.5);
  for (const [i, pause] of pauses.entries()) {
    expect(pause).toBeGreaterThanOrEqual(0.75 * Math.min(2 ** i, 16));
    expect(pause).toBeLessThanOrEqual(1.25 * Math.min(2 ** i, 16));
  }
  expect(missed).toBe(asked.length);
  page.abort();
  expect(await waiting).toBe('AbortError');
  const before = asked.length;
  window.dispatchEvent(new Event('online'));
  await vi.advanceTimersByTimeAsync(120_000);
  expect(asked).toHaveLength(before);
});

test('001.11 · 网络一回来马上再问，只问一次；明确的拒绝不再问', async () => {
  answer = () => {
    throw new TypeError('Failed to fetch');
  };
  const reply = keepAsking<{ user: string }>('/conversations', new AbortController().signal);
  await vi.advanceTimersByTimeAsync(10_000);
  const before = asked.length;
  answer = () => Response.json({ user: 'local:xiaoyu' });
  window.dispatchEvent(new Event('online'));
  expect(await reply).toEqual({ user: 'local:xiaoyu' });
  await vi.advanceTimersByTimeAsync(60_000);
  expect(asked).toHaveLength(before + 1);
  answer = () => Response.json({ error: 'unavailable' }, { status: 401 });
  await expect(keepAsking('/conversations', new AbortController().signal)).rejects.toMatchObject({ status: 401 });
  expect(asked).toHaveLength(before + 2);
});
