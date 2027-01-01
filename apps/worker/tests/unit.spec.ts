import { monitor, type Database } from '@meetmomo/momo-database';
import { captureLog } from '@meetmomo/momo-probe/log';
import { expect, test, vi } from 'vitest';
import { poll } from '../dist/index.js';

test('checks readiness before resuming and stops polling on shutdown', async () => {
  vi.useFakeTimers();
  try {
    const stop = new AbortController();
    const ready = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(undefined);
    const consume = vi
      .fn()
      .mockRejectedValueOnce(new Error('disconnect'))
      .mockImplementation(() => {
        stop.abort();
        return true;
      });
    const task = poll(ready, consume, stop.signal);
    await vi.advanceTimersByTimeAsync(1500);
    expect(consume).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    await task;
    expect(ready).toHaveBeenCalledTimes(3);
    expect(consume).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

// Like the database at its time limit: the code is on the cause.
const timedOut = () =>
  Promise.reject(
    new Error('Failed query', { cause: Object.assign(new Error('canceling statement'), { code: '57014' }) })
  );
// Only the clock is set by hand. The waits between two tries are real.
async function watched(run: (at: (seconds: number) => void, stop: AbortController) => Promise<void>) {
  const found: Record<string, unknown>[] = [];
  const restore = captureLog((_, line) => found.push(JSON.parse(line)));
  vi.useFakeTimers({ toFake: ['Date'] });
  const start = Date.now();
  try {
    await run(seconds => vi.setSystemTime(start + seconds * 1000), new AbortController());
  } finally {
    restore();
    vi.useRealTimers();
  }
  return found.map(({ event, error }) => [event, error]);
}

test('101.2 · 清理和检查队列的查询一直失败时，任务照常处理，日志写明原因', async () => {
  const execute = vi.fn(timedOut);
  const inspect = monitor({ execute } as unknown as Database);
  let jobs = 0;
  const logged = await watched((at, stop) => {
    const next = async () => {
      await inspect();
      at(++jobs);
      if (jobs === 40) stop.abort();
      return true;
    };
    return poll(async () => {}, next, stop.signal);
  });
  expect(jobs).toBe(40);
  // Each try may take two seconds, so it is not made before every job: all five at once, and after 30 seconds the four
  // that are due more than once a minute.
  expect(execute).toHaveBeenCalledTimes(9);
  expect(logged).toEqual(Array(9).fill(['monitor_failed', 'Error:57014']));
});

test('101.2 · 取任务一直失败时，日志马上写明原因，之后每分钟一次', async () => {
  let tries = 0;
  const logged = await watched((at, stop) => {
    const next = () => {
      at(30 * tries++);
      if (tries === 3) stop.abort();
      return timedOut();
    };
    return poll(async () => {}, next, stop.signal);
  });
  expect(tries).toBe(3);
  expect(logged).toEqual(Array(2).fill(['worker_waiting', 'Error:57014']));
});
