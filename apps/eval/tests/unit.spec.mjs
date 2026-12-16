import { afterEach, expect, test, vi } from 'vitest';
import { smoke } from '../dist/index.js';

afterEach(() => vi.unstubAllGlobals());

test('does not submit the probe when the worker cannot accept work', async () => {
  const request = vi.fn(async url => Response.json({ live: true, ready: !url.startsWith('http://worker') }));
  vi.stubGlobal('fetch', request);
  await expect(smoke('http://api', 'http://worker')).rejects.toThrow('Worker ready');
  expect(request).toHaveBeenCalledTimes(4);
});
