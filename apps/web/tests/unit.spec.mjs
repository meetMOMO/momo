import { afterEach, expect, test, vi } from 'vitest';
import { checks, measure } from '../src/checks.ts';

afterEach(() => vi.unstubAllGlobals());

test.each([
  ['site', () => new Response('<html>unrelated</html>')],
  ['route', () => new Response('Page not found', { status: 404 })],
  ['asset', () => Response.json({ app: 'other', probe: 'static-v1' })],
  ['headers', () => new Response(null, { headers: { 'X-Ember-Preview': 'static' } })]
])('does not report false success for %s', async (id, response) => {
  vi.stubGlobal('fetch', response);
  const result = await measure(checks.find(check => check.id === id));
  expect(result.passed).toBe(false);
  expect(result.detail).toBeTruthy();
});
