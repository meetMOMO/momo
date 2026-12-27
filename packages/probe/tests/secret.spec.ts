import { randomBytes } from 'node:crypto';
import { expect, test } from 'vitest';
import { lock, publicHalf, unlock } from '../dist/secret.js';

const secret = randomBytes(32).toString('hex');
const about = 'https://api.example';

test('511.2 · 锁上的密钥只有拿着私钥、地址也对的一方能打开', () => {
  const owner = publicHalf(secret);
  const locked = lock(owner, 'not-a-real-key', about);
  expect(locked).not.toContain('not-a-real-key');
  expect(unlock(secret, locked, about)).toBe('not-a-real-key');
  // The same key locked twice looks different, so nobody can tell that two services share one.
  expect(lock(owner, 'not-a-real-key', about)).not.toBe(locked);
  expect(() => unlock(secret, locked, 'https://collector.example')).toThrow();
  expect(() => unlock(randomBytes(32).toString('hex'), locked, about)).toThrow();
  const [version, fresh, box] = locked.split('.') as [string, string, string];
  const bytes = Buffer.from(box, 'base64url');
  bytes[20]! ^= 1;
  expect(() => unlock(secret, [version, fresh, bytes.toString('base64url')].join('.'), about)).toThrow();
  for (const broken of ['', 'v1', 'v1.x.y', `v2.${fresh}.${box}`])
    expect(() => unlock(secret, broken, about)).toThrow();
});

test('511.2 · 私钥格式不对就不用', () => {
  for (const value of ['', 'abc', 'Z'.repeat(64)]) expect(() => publicHalf(value)).toThrow();
});
