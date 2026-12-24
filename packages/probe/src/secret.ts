import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

// Passwords and recovery codes, for users and for operators. Only a salt and what scrypt makes of the two is ever kept.
const derive = promisify(scrypt) as (secret: string, salt: string, length: number) => Promise<Buffer>;

export const makeSalt = () => randomBytes(16).toString('hex');
export const deriveKey = async (secret: string, salt: string) => (await derive(secret, salt, 64)).toString('hex');
export async function keep(secret: string) {
  const salt = makeSalt();
  return { salt, key: await deriveKey(secret, salt) };
}
// Without a stored one it costs the same work and says no.
export async function matches(secret: string, stored: { salt: string; key: string } | undefined) {
  const key = Buffer.from(await deriveKey(secret, stored?.salt ?? makeSalt()), 'hex');
  const expected = Buffer.from(stored?.key ?? '', 'hex');
  return key.length === expected.length && timingSafeEqual(key, expected);
}
// Two secrets of any length, compared without telling how much of them agrees.
export function same(a: string, b: string) {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(a), digest(b));
}

// Something to read out or write down: 80 bits, without the letters that look like digits.
const letters = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const makeCode = () =>
  [...randomBytes(16)].map((byte, at) => (at && at % 4 === 0 ? '-' : '') + letters[byte & 31]).join('');
export const readCode = (typed: string) =>
  typed
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
