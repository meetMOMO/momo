import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { watchClaim } from '../dist/chat/watchdog.js';
import { Denied, Stale } from '../dist/chat/store.js';
import { captureLog } from '@meetmomo/momo-probe/log';

let lines, restore;
beforeEach(() => {
  vi.useFakeTimers();
  lines = [];
  restore = captureLog((level, line) => lines.push({ level, ...JSON.parse(line) }));
});
afterEach(() => {
  vi.useRealTimers();
  restore();
});

const poolTimeout = () => new Error('timeout exceeded when trying to connect');
const statementTimeout = () =>
  Object.assign(new Error('canceling statement due to statement timeout'), { code: '57014' });

test('a failed recheck is not a revocation: the call continues and later checks still run', async () => {
  const failures = [poolTimeout(), statementTimeout(), new Error('Connection terminated unexpectedly')];
  const check = vi.fn(async () => {
    const failure = failures.shift();
    if (failure) throw failure;
  });
  const watch = watchClaim(check, new AbortController().signal, 250, { turn: 'turn-1', purpose: 'generation' });
  await vi.advanceTimersByTimeAsync(1000);
  expect(check).toHaveBeenCalledTimes(4);
  expect(watch.revoked.aborted).toBe(false);
  // One line per watched call, not one per tick during an outage, and no error message.
  expect(lines).toHaveLength(1);
  expect(lines[0]).toMatchObject({ level: 'warn', event: 'claim_recheck_failed', turn: 'turn-1', error: 'Error' });
  expect(JSON.stringify(lines[0])).not.toMatch(/timeout exceeded/);
  watch.stop();
});

test.each([
  ['a stale claim', () => new Stale()],
  ['an account no longer admitted', () => new Denied(401)],
  ['a closed text channel', () => new Denied(503)],
  ['a removed conversation', () => new Denied(404)]
])('%s revokes the call, even after transient failures', async (_name, answer) => {
  let calls = 0;
  const check = vi.fn(async () => {
    calls++;
    if (calls < 3) throw poolTimeout();
    throw answer();
  });
  const watch = watchClaim(check, new AbortController().signal, 250);
  await vi.advanceTimersByTimeAsync(500);
  expect(watch.revoked.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(250);
  expect(watch.revoked.aborted).toBe(true);
  await vi.advanceTimersByTimeAsync(1000);
  expect(check).toHaveBeenCalledTimes(3);
  watch.stop();
});

test('a slow recheck never overlaps the next one', async () => {
  let release;
  const check = vi.fn(() => new Promise(resolve => (release = resolve)));
  const watch = watchClaim(check, new AbortController().signal, 250);
  await vi.advanceTimersByTimeAsync(1000);
  expect(check).toHaveBeenCalledTimes(1);
  release();
  await vi.advanceTimersByTimeAsync(250);
  expect(check).toHaveBeenCalledTimes(2);
  watch.stop();
});

test('no recheck after the call times out', async () => {
  const until = new AbortController();
  const check = vi.fn(async () => {});
  const watch = watchClaim(check, until.signal, 250);
  await vi.advanceTimersByTimeAsync(250);
  until.abort();
  await vi.advanceTimersByTimeAsync(1000);
  expect(check).toHaveBeenCalledTimes(1);
  expect(watch.revoked.aborted).toBe(false);
  watch.stop();
});

test('after stop, an in-flight recheck that turns stale changes nothing', async () => {
  let reject;
  const check = vi.fn(() => new Promise((_, fail) => (reject = fail)));
  const watch = watchClaim(check, new AbortController().signal, 250);
  await vi.advanceTimersByTimeAsync(250);
  watch.stop();
  reject(new Stale());
  await vi.advanceTimersByTimeAsync(1000);
  expect(watch.revoked.aborted).toBe(false);
  expect(check).toHaveBeenCalledTimes(1);
});
