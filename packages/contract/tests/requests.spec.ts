import { expect, test } from 'vitest';
import {
  agentInput,
  deletionRequest,
  deletionScope,
  factKeys,
  loginRequest,
  messageRequest,
  pendingReview
} from '../dist/index.js';

const id = '7d0f6a7e-3b1c-4a57-9d55-2f1f7c8b3a10';

test('a message needs a client id and visible text, at most 2000 characters', () => {
  expect(messageRequest.parse({ client_message_id: id, input: '你好' })).toEqual({
    client_message_id: id,
    input: '你好'
  });
  expect(() => messageRequest.parse({ client_message_id: id, input: '   ' })).toThrow();
  expect(() => messageRequest.parse({ client_message_id: id, input: 'x'.repeat(2001) })).toThrow();
  expect(() => messageRequest.parse({ client_message_id: 'not-a-uuid', input: 'hi' })).toThrow();
  expect(() => messageRequest.parse({ client_message_id: id, input: 'hi', extra: true })).toThrow();
});

test('a deletion names a fact key or all, and its revision is a 64-character digest', () => {
  expect(deletionScope.parse({ key: 'city' })).toEqual({ key: 'city', extras: [] });
  expect(() => deletionScope.parse({ key: 'password' })).toThrow();
  expect(() => deletionRequest.parse({ key: 'all', revision: 'short' })).toThrow();
  expect(deletionRequest.parse({ key: 'all', revision: 'a'.repeat(64) }).extras).toEqual([]);
  expect(factKeys).toContain('color');
});

test('login and agent profiles reject oversized or malformed values', () => {
  expect(() => loginRequest.parse({ user: '', password: 'x' })).toThrow();
  expect(agentInput.parse({ name: ' Momo ', description: '', style: '', version: 0 }).name).toBe('Momo');
  expect(() => agentInput.parse({ name: '-x', description: '', style: '', version: 0 })).toThrow();
  expect(() => agentInput.parse({ name: 'Momo', description: 'a\0b', style: '', version: 0 })).toThrow();
});

// MOMO-US-113 AC1, AC3: the notice counts only items waiting for a decision, by category, and leads to the newest one.
test('pending review counts only proposed items per category and names the first one', () => {
  const item = (id: string, kind: 'event' | 'habit' | 'person' | 'trait', state: string) => ({ id, kind, state });
  expect(pendingReview([])).toEqual({
    total: 0,
    kinds: {
      event: { count: 0, first: null },
      habit: { count: 0, first: null },
      person: { count: 0, first: null },
      trait: { count: 0, first: null }
    }
  });
  const list = [
    item('e2', 'event', 'proposed'),
    item('p1', 'person', 'confirmed'),
    item('e1', 'event', 'proposed'),
    item('t1', 'trait', 'proposed'),
    item('h1', 'habit', 'withdrawn'),
    item('t0', 'trait', 'collecting'),
    item('p2', 'person', 'proposed'),
    item('p3', 'person', 'ended')
  ];
  expect(pendingReview(list)).toEqual({
    total: 4,
    kinds: {
      event: { count: 2, first: 'e2' },
      habit: { count: 0, first: null },
      person: { count: 1, first: 'p2' },
      trait: { count: 1, first: 't1' }
    }
  });
  // Handling one category leaves the others as they were.
  expect(pendingReview(list.filter(c => c.kind !== 'event')).kinds.trait).toEqual({ count: 1, first: 't1' });
  expect(pendingReview(list.filter(c => c.state !== 'proposed')).total).toBe(0);
});
