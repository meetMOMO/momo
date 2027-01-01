import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { captureLog } from '@meetmomo/momo-probe/log';
import { createEngine, startRunner } from '../dist/chat/engine.js';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

// readyTurnUsers is the only plain execute. Each claim opens one transaction; this fake finds no turn.
function fakeDatabase(ready?) {
  const db: any = {
    polls: 0,
    claims: 0,
    async execute() {
      db.polls++;
      const users = typeof ready === 'function' ? ready() : ready;
      return { rows: users.map(user_id => ({ user_id })) };
    },
    async transaction() {
      db.claims++;
      return undefined;
    }
  };
  return db;
}

test('one query per tick finds pending accounts; only accounts this engine admits are claimed', async () => {
  const db = fakeDatabase(['local:a', 'synthetic-a', 'local:b']);
  const engine = createEngine(db, {} as any, user => user.startsWith('local:'));
  const runner = startRunner(engine, { pollMs: 1000 });
  await vi.advanceTimersByTimeAsync(1000);
  expect(db.polls).toBe(1);
  expect(db.claims).toBe(2);
  await runner.stop();
});

test('nothing is polled or woken while every slot is busy', async () => {
  const db = fakeDatabase(['local:a', 'local:b']);
  let release;
  db.transaction = vi.fn(() => new Promise(resolve => (release = resolve)));
  const engine = createEngine(db, {} as any, () => true);
  const runner = startRunner(engine, { slots: 1, pollMs: 1000 });
  await vi.advanceTimersByTimeAsync(1000);
  // The first account takes the only slot; the second waits for the next tick.
  expect(db.transaction).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(3000);
  runner.wake('local:b');
  expect(db.polls).toBe(1);
  expect(db.transaction).toHaveBeenCalledTimes(1);
  release(undefined);
  await vi.advanceTimersByTimeAsync(1000);
  expect(db.polls).toBe(2);
  expect(db.transaction).toHaveBeenCalledTimes(2);
  release(undefined);
  await runner.stop();
});

test('a failed poll is retried on the next tick without stopping the runner', async () => {
  let fail = true;
  const db = fakeDatabase(() => {
    if (fail) throw new Error('database unavailable');
    return ['local:a'];
  });
  const engine = createEngine(db, {} as any, () => true);
  const runner = startRunner(engine, { pollMs: 1000 });
  await vi.advanceTimersByTimeAsync(1000);
  expect(db.claims).toBe(0);
  fail = false;
  await vi.advanceTimersByTimeAsync(1000);
  expect(db.claims).toBe(1);
  await runner.stop();
});

test('412.9 · 查不到有谁的消息在等的时候，日志里一分钟最多写一行，恢复以后不再写', async () => {
  let fail = true;
  const db = fakeDatabase(() => {
    if (fail)
      throw Object.assign(new Error('Failed query: select …'), {
        cause: Object.assign(new Error('timeout'), { code: '57014' })
      });
    return [];
  });
  const lines: string[] = [];
  const stop = captureLog((_, line) => lines.push(line));
  const runner = startRunner(
    createEngine(db, {} as any, () => true),
    { pollMs: 1000 }
  );
  await vi.advanceTimersByTimeAsync(59_000);
  expect(db.polls).toBe(59);
  expect(lines).toHaveLength(1);
  expect(JSON.parse(lines[0]!)).toMatchObject({ event: 'turns_not_polled', error: 'Error:57014' });
  await vi.advanceTimersByTimeAsync(90_000);
  expect(lines).toHaveLength(3);
  fail = false;
  await vi.advanceTimersByTimeAsync(120_000);
  expect(lines).toHaveLength(3);
  await runner.stop();
  stop();
});
