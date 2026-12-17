import { expect, test } from 'vitest';
import { agentInput, deletionRequest, deletionScope, factKeys, loginRequest, messageRequest } from '../dist/index.js';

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
