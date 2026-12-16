import { afterEach, expect, test, vi } from 'vitest';
import { runProbe } from '../dist/index.js';
import { mock } from '../dist/mock.js';

const origin = new URL('http://mock');
afterEach(() => vi.unstubAllGlobals());

test.each(['generation', 'review'])('stops at %s failure without writing', async stage => {
  const db = { transaction: vi.fn() };
  vi.stubGlobal('fetch', (url, init) =>
    stage === 'generation' || url.pathname === '/review'
      ? new Response('private', { status: 503 })
      : mock.request(url.href, init)
  );
  expect(await runProbe(db, origin)).toBe(stage);
  expect(db.transaction).not.toHaveBeenCalled();
});

test('rejects unexpected drafts even on HTTP 200', async () => {
  vi.stubGlobal('fetch', () => new Response('unknown draft'));
  expect(await runProbe({}, origin)).toBe('generation');
  const res = await mock.request('/review', { method: 'POST', body: 'unknown draft' });
  expect(await res.text()).toBe('rejected');
});
