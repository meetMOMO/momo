import { randomBytes } from 'node:crypto';
import { expect, test } from 'vitest';
import { lock, publicHalf, unlock, weakPassword } from '../dist/secret.js';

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

test.each([
  ...['password', 'Password1', 'P@ssw0rd', 'qwertyuiop', '1qaz2wsx', 'woaini1314', 'a12345678', ' abc123456 '],
  ...['12345678', '1234567890', '87654321', 'abcdefgh', '88888888', 'aaaaaaaa', '12341234', '520520520', 'abababab'],
  ...['xiaoyu-zhang', 'Xiaoyu-Zhang', 'xiaoyu-zhang123', 'xiaoyu-zhang2027'],
  // As long as the console asks for, and no better for it.
  ...[
    'password1234',
    'admin1234567',
    '123456123456',
    'adminadminadmin',
    '1q2w3e4r5t6y',
    'qwertyuiop123',
    'Admin@123456'
  ],
  ...['admin20270101', 'momo123456admin', 'xiaoyu-zhangadmin', '123456xiaoyu-zhang', 'password!', 'passwordpassword'],
  ...['abc123abc123', '666666888888', 'ghijklmnghijklmn', 'xiaoyu-zhang@2027']
])('404.9 · 别人最先会猜的口令算弱：%s', secret => expect(weakPassword(secret, 'xiaoyu-zhang')).toBe(true));
test.each([
  ...['correct horse battery', 'sample-password', '雨天想吃小馄饨', '12345678901x', '13572468', 'abcdefgh1x'],
  ...['xiaoyu-zhang-likes-rain', 'my xiaoyu-zhang', randomBytes(8).toString('hex')],
  ...['password is rain', 'administrate-me', 'momo likes noodles', '83920174', 'rvq7-kdtwrvq7-kdtw', 'hello小馄饨123']
])('404.9 · 别的口令照样能用：%s', secret => expect(weakPassword(secret, 'xiaoyu-zhang')).toBe(false));
// Every word can end where another one starts, so a slow way to read this would take for ever.
test('404.9 · 最长的口令也马上查完', () => {
  const before = performance.now();
  for (const piece of ['a1b2c3d4', '123456', '1', '111111123456', 'adminroot'])
    weakPassword(`${piece.repeat(128)}`.slice(0, 127) + 'é', 'a');
  expect(performance.now() - before).toBeLessThan(500);
});
