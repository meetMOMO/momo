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
