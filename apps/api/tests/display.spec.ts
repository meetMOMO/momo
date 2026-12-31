import { expect, test } from 'vitest';
import { deviceToken } from '../dist/chat/logins.js';

test('627.2 · 设备令牌逐字不变，不然已经绑定的圆屏算出来的钥匙对不上', async () => {
  // A display keeps the token it got once and derives its Bluetooth secret from every character of it. The server works
  // out the same token again, so another order or header here would make every display out there a stranger.
  const token = await deviceToken('key', 'local:test', '0b0e7d3c-6f0a-4a53-9f0e-0d6c1d3c2b1a');
  expect(
    token
      .split('.')
      .map(part => Buffer.from(part, 'base64url').toString())
      .slice(0, 2)
  ).toEqual([
    '{"alg":"HS256","typ":"JWT"}',
    '{"iss":"momo-local","aud":"momo-device","sub":"local:test","jti":"0b0e7d3c-6f0a-4a53-9f0e-0d6c1d3c2b1a"}'
  ]);
});
