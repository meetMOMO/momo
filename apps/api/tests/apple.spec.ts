import { generateKeyPairSync } from 'node:crypto';
import { captureLog } from '@meetmomo/momo-probe/log';
import { sign } from 'hono/jwt';
import { expect, test } from 'vitest';
import { appleAccounts, readAppleKey } from '../dist/chat/apple.js';
import { fakeApple, hashOf, nonceOf } from './apple-fixture.ts';

// MOMO-US-615: what counts as a statement of Apple's. The routes are in apple.operator.ts.
function site(start = Date.UTC(2026, 11, 31, 8)) {
  const clock = { now: start };
  const apple = fakeApple(() => clock.now);
  const ours = appleAccounts(apple.settings, { fetch: apple.fetch, now: () => clock.now });
  return { apple, clock, ...ours };
}
// Everything the program writes down while `work` runs.
async function logged(work: () => Promise<void>) {
  const lines: string[] = [];
  const stop = captureLog((_, line) => lines.push(line));
  await work().finally(stop);
  return lines.join('\n');
}
const denied = (work: Promise<unknown>, status = 401) => expect(work).rejects.toMatchObject({ status });

test('615.2 · Apple 签的、给这个 App 的、刚刚签的才算数', async () => {
  // The library that checks signatures and the end time reads the real clock.
  // This process has been running for longer than a statement lasts, so that its age is what counts.
  const { apple, clock, whoIs } = site(Date.now() - 12 * 60_000);
  clock.now += 12 * 60_000;
  const nonce = nonceOf();
  await expect(whoIs(await apple.statement('person-1', nonce))).resolves.toBe('person-1');
  const at = Math.floor(clock.now / 1000);
  await expect(whoIs(await apple.statement('person-1', nonce, { iat: at - 9 * 60 }))).resolves.toBe('person-1');
  for (const change of [
    { iss: 'https://example.com' },
    { aud: 'com.example.other' },
    { aud: undefined },
    { exp: at - 1 },
    { exp: undefined },
    { iat: at - 11 * 60 },
    { iat: at + 5 * 60 },
    { iat: undefined },
    { sub: '' },
    { sub: undefined },
    { nonce: undefined },
    // The words themselves instead of their digest: whoever reads the statement could then use it.
    { nonce }
  ])
    await denied(whoIs(await apple.statement('person-1', nonce, change)));
  await denied(whoIs({ ...(await apple.statement('person-1', nonce)), nonce: nonceOf() }));
});

test('615.2 · 别人签的、换了算法的、不成样子的都不认', async () => {
  const { apple, whoIs } = site(Date.now());
  const nonce = nonceOf();
  const { token } = await apple.statement('person-1', nonce);
  const [header, body, signature] = token.split('.');
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const claims = JSON.parse(Buffer.from(body!, 'base64url').toString());
  const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ format: 'jwk' });
  const forged = [
    `${header}.${encode({ ...claims, sub: 'person-2' })}.${signature}`,
    `${encode({ alg: 'none', kid: 'first' })}.${body}.`,
    await sign(claims, 'guess', 'HS256'),
    await sign(claims, { ...other, kid: 'first', alg: 'RS256' } as any, 'RS256'),
    await sign(claims, { ...other, kid: 'unheard-of', alg: 'RS256' } as any, 'RS256'),
    `${encode({ alg: 'RS256' })}.${body}.${signature}`,
    'a.b.c',
    'nothing'
  ];
  for (const token of forged) await denied(whoIs({ token, nonce }));
});

test('615.2 · 一份凭证只能登录一次，服务器重新启动以后也一样', async () => {
  const { apple, spend, whoIs, clock } = site(Date.now());
  const statement = await apple.statement('person-1', nonceOf());
  await expect(whoIs(statement)).resolves.toBe('person-1');
  spend(statement);
  // Two at once both got this far. Later it is refused before anything is done with it.
  expect(() => spend(statement)).toThrow();
  await denied(whoIs(statement));
  spend(await apple.statement('person-1', nonceOf()));
  // The next process does not know what was used.
  clock.now += 2000;
  const next = appleAccounts(apple.settings, { fetch: apple.fetch, now: () => clock.now });
  await denied(next.whoIs(statement));
  await expect(next.whoIs(await apple.statement('person-1', nonceOf()))).resolves.toBe('person-1');
});

test('615.2 · Apple 换了密钥能跟上；乱写的密钥编号不会让服务器一直去问', async () => {
  const { apple, clock, whoIs } = site(Date.now());
  const say = async (kid?: string) => whoIs(await apple.statement('person-1', nonceOf(), {}, kid));
  await Promise.all([say(), say(), say()]);
  expect(apple.asked).toEqual(['/auth/keys']);
  apple.newKey('second');
  // Asked a moment ago, so not again yet.
  await denied(say('second'));
  expect(apple.asked.length).toBe(1);
  clock.now += 61_000;
  await expect(say('second')).resolves.toBe('person-1');
  await say();
  expect(apple.asked.length).toBe(2);
});

test('615.2 · Apple 收回的密钥几小时后不再认；问不到 Apple 时说稍后再试，不说登录不对', async () => {
  const { apple, clock, whoIs } = site(Date.now());
  // Signed at every moment of this test, with the key Apple takes back in the middle of it.
  const sign = () => apple.statement('person-1', nonceOf(), { exp: Math.floor(clock.now / 1000) + 600 });
  await expect(whoIs(await sign())).resolves.toBe('person-1');
  apple.newKey('second');
  apple.withdraw('first');
  await expect(whoIs(await sign())).resolves.toBe('person-1');
  clock.now += 7 * 3_600_000;
  apple.broken.keys = true;
  const late = await sign();
  const text = await logged(() => denied(whoIs(late), 503));
  expect(text).toContain('apple_keys_unavailable');
  expect(text).not.toContain(late.token);
  apple.broken.keys = false;
  await denied(whoIs(late));
});

test('615.7 · 删除后用当场给的授权码取消 Apple 的授权；人不对、Apple 不答应都只说没取消', async () => {
  const { apple, end } = site(Date.now());
  await expect(end(apple.code('person-1'), 'person-1')).resolves.toBe(true);
  expect(apple.asked).toEqual(['/auth/token', '/auth/revoke']);
  expect(apple.tokens.size).toBe(0);
  // Another Apple account on the same phone keeps its own.
  await expect(end(apple.code('person-2'), 'person-1')).resolves.toBe(false);
  expect(apple.tokens.size).toBe(1);
  const text = await logged(async () => {
    await expect(end('made-up-code', 'person-1')).resolves.toBe(false);
    apple.broken.revoke = true;
    await expect(end(apple.code('person-1'), 'person-1')).resolves.toBe(false);
  });
  expect(text).toContain('apple_revoke_failed');
  expect(text).not.toMatch(/made-up-code|person-1/);
});

test('615.9 · 密钥按文件原样、连成一行或带 \\n 都能读，别的种类不行', () => {
  const { settings } = fakeApple();
  const lines = settings.key.trim().split('\n');
  const read = readAppleKey(settings.key);
  expect(read.crv).toBe('P-256');
  for (const text of [lines.slice(1, -1).join(''), lines.join('\\n'), lines.join(''), ` ${lines.join('\r\n')} `])
    expect(readAppleKey(text)).toEqual(read);
  const wrong = generateKeyPairSync('ec', { namedCurve: 'P-384' }).privateKey.export({ format: 'pem', type: 'pkcs8' });
  for (const text of ['', 'not a key', wrong as string]) expect(() => readAppleKey(text)).toThrow();
  expect(hashOf('abc')).toMatch(/^ba7816bf/);
});
