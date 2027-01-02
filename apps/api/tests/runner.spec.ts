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
      return { rows: users.map(user => (typeof user === 'string' ? { user_id: user, urgent: false } : user)) };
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

test('no ordinary message is taken up while every slot is busy', async () => {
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
  expect(db.transaction).toHaveBeenCalledTimes(1);
  release(undefined);
  await vi.advanceTimersByTimeAsync(1000);
  expect(db.polls).toBe(5);
  expect(db.transaction).toHaveBeenCalledTimes(2);
  release(undefined);
  await runner.stop();
});

test('001.19 · 一个账号写得再多也只占它那几个位置，别人的照样马上处理；有人可能有危险时，位置全满也不等', async () => {
  const free: (() => void)[] = [];
  const db = fakeDatabase(['local:many', 'local:other']);
  const engine = createEngine(db, {} as any, () => true);
  db.transaction = vi.fn(() => new Promise<void>(resolve => free.push(() => resolve(undefined))));
  const runner = startRunner(engine, { slots: 4, share: 2, pollMs: 1000 });
  const open = () => db.transaction.mock.calls.length;
  for (let i = 0; i < 40; i++) runner.wake('local:many');
  expect(open()).toBe(2);
  runner.wake('local:other');
  expect(open()).toBe(3);
  // Its own cry for help needs none of these places, and neither does anybody else's once all are taken.
  runner.wake('local:many', true);
  expect(open()).toBe(4);
  runner.wake('local:late');
  expect(open()).toBe(4);
  runner.wake('local:late', true);
  expect(open()).toBe(5);
  for (let i = 0; i < 40; i++) runner.wake('local:many', true);
  expect(open()).toBe(5);
  // The places come back.
  for (const end of free.splice(0)) end();
  await vi.advanceTimersByTimeAsync(0);
  runner.wake('local:many');
  expect(open()).toBe(6);
  for (const end of free) end();
  await runner.stop();
});

test('001.19 · 位置全满时，没接上的求助下一秒就再接，不等别人写完', async () => {
  const free: (() => void)[] = [];
  const db = fakeDatabase(['local:many', 'local:late']);
  const engine = createEngine(db, {} as any, () => true);
  db.transaction = vi.fn(() => new Promise<void>(resolve => free.push(() => resolve(undefined))));
  const runner = startRunner(engine, { slots: 2, share: 1, pollMs: 1000 });
  for (const user of ['local:many', 'local:other']) runner.wake(user);
  // No connection was free at that moment.
  db.transaction.mockImplementationOnce(async () => {
    throw new Error('timeout exceeded when trying to connect');
  });
  db.execute = async () => ({
    rows: [
      { user_id: 'local:help', urgent: true },
      { user_id: 'local:many', urgent: true },
      { user_id: 'local:late', urgent: false }
    ]
  });
  const stop = captureLog(() => {});
  runner.wake('local:help', true);
  await vi.advanceTimersByTimeAsync(0);
  expect(db.transaction).toHaveBeenCalledTimes(3);
  await vi.advanceTimersByTimeAsync(1000);
  // The one that failed, and one of an account whose own place is taken. The ordinary one waits.
  expect(db.transaction).toHaveBeenCalledTimes(5);
  await vi.advanceTimersByTimeAsync(5000);
  expect(db.transaction.mock.calls.length).toBeLessThanOrEqual(6);
  for (const end of free) end();
  await runner.stop();
  stop();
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
