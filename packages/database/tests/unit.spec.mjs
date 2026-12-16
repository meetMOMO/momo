import { expect, test } from 'vitest';
import { asUser, connect } from '../dist/index.js';

test('requires an explicit database connection', () => {
  expect(() => connect('')).toThrow('DATABASE_URL');
});

test('identity is set on the same transaction before business queries', async () => {
  const calls = [];
  const tx = { execute: async () => calls.push('identity') };
  const result = await asUser({ transaction: run => run(tx) }, 'synthetic-a', async current => {
    expect(current).toBe(tx);
    calls.push('query');
    return 42;
  });
  expect(result).toBe(42);
  expect(calls).toEqual(['identity', 'query']);
});
