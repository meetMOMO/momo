import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createPrivateKey,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
  scrypt,
  timingSafeEqual,
  type KeyObject
} from 'node:crypto';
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

// A key of an outside service, typed into the console and read by the chat service alone (MOMO-US-511). The console gets
// the public half: it can lock something in and cannot open it again. `about` is the address the key belongs to, so a key
// that was saved for one address opens for no other.
const x25519 = Buffer.from('302e020100300506032b656e04220420', 'hex');
const ownKey = (secret: string) => {
  if (!/^[0-9a-f]{64}$/.test(secret)) throw new Error('要是 64 位十六进制数字');
  return createPrivateKey({ key: Buffer.concat([x25519, Buffer.from(secret, 'hex')]), format: 'der', type: 'pkcs8' });
};
const shown = (key: KeyObject) => String(key.export({ format: 'jwk' }).x);
const seen = (x: string) => createPublicKey({ key: { kty: 'OKP', crv: 'X25519', x }, format: 'jwk' });
export const publicHalf = (secret: string) => shown(createPublicKey(ownKey(secret)));

const boxKey = (privateKey: KeyObject, publicKey: KeyObject, fresh: string, owner: string) =>
  Buffer.from(
    hkdfSync('sha256', diffieHellman({ privateKey, publicKey }), `${fresh}.${owner}`, 'momo-provider-key', 32)
  );
export function lock(owner: string, value: string, about: string) {
  const pair = generateKeyPairSync('x25519');
  const fresh = shown(pair.publicKey);
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', boxKey(pair.privateKey, seen(owner), fresh, owner), nonce);
  const data = Buffer.concat([cipher.setAAD(Buffer.from(about)).update(value, 'utf8'), cipher.final()]);
  return ['v1', fresh, Buffer.concat([nonce, data, cipher.getAuthTag()]).toString('base64url')].join('.');
}
export function unlock(secret: string, locked: string, about: string) {
  const [version, fresh, box] = locked.split('.');
  const bytes = Buffer.from(box ?? '', 'base64url');
  if (version !== 'v1' || !fresh || bytes.length < 29) throw new Error('not a locked value');
  const key = boxKey(ownKey(secret), seen(fresh), fresh, publicHalf(secret));
  const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12)).setAAD(Buffer.from(about));
  decipher.setAuthTag(bytes.subarray(-16));
  return Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]).toString('utf8');
}
