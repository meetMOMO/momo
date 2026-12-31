import { createHash } from 'node:crypto';
import { beforeEach, expect, test, vi } from 'vitest';
import { askApple } from '../src/apple.ts';

// MOMO-US-615: what goes to Apple, and what comes back. Apple's sheet is a stand-in.
const apple = vi.hoisted(() => ({ asked: [] as any[], answer: (() => ({})) as () => any }));
vi.mock('expo-apple-authentication', () => ({
  signInAsync: async (options: unknown) => (apple.asked.push(options), apple.answer())
}));
vi.mock('expo-crypto', async () => {
  const { createHash, randomBytes } = await import('node:crypto');
  return {
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
    getRandomBytesAsync: async (count: number) => new Uint8Array(randomBytes(count)),
    digestStringAsync: async (_: string, text: string) => createHash('sha256').update(text).digest('hex')
  };
});
beforeEach(() => {
  apple.asked = [];
  apple.answer = () => ({ identityToken: 'token', authorizationCode: 'code' });
});
const fails = (code: string) => () => {
  throw Object.assign(new Error('no'), { code });
};

test('615.3 · 给 Apple 的是随机数的摘要，不要姓名和邮箱；每次都换一个', async () => {
  const [first, second] = [(await askApple())!, (await askApple())!];
  expect(first).toMatchObject({ token: 'token', code: 'code' });
  expect(first.nonce).toMatch(/^[0-9a-f]{64}$/);
  expect(first.nonce).not.toBe(second.nonce);
  expect(apple.asked[0]).toEqual({ nonce: createHash('sha256').update(first.nonce).digest('hex') });
});

test('615.3 · 自己关掉不算出错；别的都说清楚，不会当成 App 坏了', async () => {
  apple.answer = fails('ERR_REQUEST_CANCELED');
  expect(await askApple()).toBeUndefined();
  for (const answer of [fails('ERR_REQUEST_UNKNOWN'), fails('ERR_UNAVAILABLE'), () => ({ identityToken: null })]) {
    apple.answer = answer;
    await expect(askApple()).rejects.toMatchObject({ code: 'apple_unavailable', retry: true });
  }
});
