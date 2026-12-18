import { afterEach, expect, test, vi } from 'vitest';
import { runProbe } from '../dist/index.js';
import { mock } from '../dist/mock.js';

const origin = new URL('http://mock');
afterEach(() => vi.unstubAllGlobals());

test.each(['generation', 'review'])('stops at %s failure without writing', async stage => {
  const db: any = { transaction: vi.fn() };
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
  expect(await runProbe({} as any, origin)).toBe('generation');
  const res = await mock.request('/review', { method: 'POST', body: 'unknown draft' });
  expect(await res.text()).toBe('rejected');
});

test.each(
  [[], ['你提到的找房是正在找房。'], ['你提到的现居地是苏州。'], ['我没有可以确认的现居地记录。']].map(context => ({
    context
  }))
)('synthetic-2 keeps the approved context and response length for $context', async ({ context }) => {
  const response = await mock.request('/chat/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: { tone: 'warm', input: 'synthetic-marker', context } })
  });
  expect(response.status).toBe(200);
  const draft = await response.text();
  const length = draft.match(/\p{Script=Han}/gu)?.length ?? 0;
  expect(length).toBeGreaterThanOrEqual(30);
  expect(length).toBeLessThanOrEqual(150);
  expect(draft).not.toContain('synthetic-marker');
  if (context.length) expect(draft).toContain(context[0]);
});
