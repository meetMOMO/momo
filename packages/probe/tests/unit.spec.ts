import { expect, test, vi } from 'vitest';
import { probeApi } from '../dist/index.js';

test('dependency loss changes readiness, not liveness', async () => {
  const ready = vi.fn().mockRejectedValueOnce(new Error('sensitive')).mockResolvedValue(undefined);
  const app = probeApi(ready, vi.fn());
  expect((await app.request('/health/live')).status).toBe(200);
  const failed = await app.request('/health/ready');
  expect(failed.status).toBe(503);
  expect(await failed.json()).toEqual({ ready: false });
  expect((await app.request('/health/ready')).status).toBe(200);
});

test('accepts only the synthetic fixture, never arbitrary content', async () => {
  const run = vi.fn().mockResolvedValue('complete');
  const app = probeApi(vi.fn(), run);
  const post = (json?) =>
    app.request('/api/probe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(json)
    });
  const invalid = await post({ fixture: 'ping', message: 'private' });
  expect(invalid.status).toBe(400);
  expect(await invalid.text()).not.toContain('private');
  expect(run).not.toHaveBeenCalled();
  const res = await post({ fixture: 'ping' });
  expect(await res.json()).toEqual({ stage: 'complete' });
  expect(res.headers.get('cache-control')).toBe('no-store');
});
