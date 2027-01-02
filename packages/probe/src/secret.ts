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
// What people try first who guess somebody else's password. Nobody is told that they try, and how often they may is only
// counted by where they come from (MOMO-US-404), so a password must not be one of the first. This is asked where one is
// chosen and never where somebody logs in, or those who have such a one would be shut out. The short ones are here for
// what people put them together with.
const common = new Set(
  `password password1 password12 password123 passw0rd p@ssw0rd p@ssword qwertyui qwertyuiop qwerty12 qwerty123 qwerty1234
  qwer1234 1234qwer qweasdzxc qwe123456 qweqwe123 123qweasd 123qweasdzxc 1q2w3e4r 1q2w3e4r5t q1w2e3r4 q1w2e3r4t5 1qaz2wsx
  1qaz@wsx 1qaz2wsx3edc qazwsxedc qazwsx123 zaq12wsx asdfghjk asdfghjkl asdf1234 asd123456 asdasd123 zxcvbnm1 zxcvbnm123
  zxc123456 abc12345 abc123456 abcd1234 abcd12345 abcd123456 a1234567 a12345678 a123456789 aa123456 aa12345678 aaa123456
  1234567a 12345678a 123456789a 123456aa 123456abc 1234abcd 12345qwert qwert12345 qq123456 qq123456789 123456qq 12345678910
  123456789123 1234567891 1234567899 12344321 123454321 123654789 147258369 147852369 159357456 789456123 741852963
  963852741 987654321a 11223344 1122334455 112233445566 55667788 66778899 11112222 12345600 66668888 88886666 10101010
  5201314a a5201314 5201314520 1314520520 1314521520 52013140 woaini123 woaini520 woaini521 woaini1314 woaini5201314
  iloveyou iloveyou1 iloveyou2 ilovemomo momo1234 momo12345 momo123456 momo8888 admin123 admin1234 admin12345 admin123456
  admin888 administrator root1234 root123456 test1234 test12345 test123456 guest123 welcome1 welcome123 letmein1 letmein123
  changeme changeme123 sunshine sunshine1 princess princess1 football football1 baseball basketball superman superman1
  batman123 spiderman starwars pokemon1 pikachu1 dragon123 monkey123 michael1 jennifer jordan23 charlie1 computer internet
  whatever trustno1 samsung1 xiaoming xiaoming123 zhangwei zhang123 wang1234 wang123456 li123456 liu123456 chen1234
  1q2w3e4r5t6y 1q2w3e4r5t6y7u8i q1w2e3r4t5y6 1qaz2wsx3edc4rfv qazwsxedcrfv a1b2c3d4 a1b2c3d4e5f6 123456 111111 222222 333333
  555555 666666 888888 999999 000000 admin root guest login hello qwerty qwert asdfgh zxcvbn zxcvbnm abcdef abcdefg abc123
  123abc welcome letmein monkey dragon master momo woaini 5201314`.split(/\s+/)
);
export function weakPassword(secret: string, name = ''): boolean {
  const typed = secret.trim().toLowerCase();
  // “password1234”, “admin@2027”, “momo123456admin”: nothing but such words, or the name of the account, one behind the other,
  // and a number at the end. `ends` grows while it is read, and holds every place where a word can end.
  const words = name ? [...common, name.toLowerCase()] : common;
  const ends = new Set([0]);
  for (const at of ends) for (const word of words) if (typed.startsWith(word, at)) ends.add(at + word.length);
  ends.delete(0);
  if ([...ends].some(at => /^[@!#._-]?\d*[@!#.]?$/.test(typed.slice(at)))) return true;
  // “88888888”, “123456123456”: a piece over and over that would be no password by itself.
  for (let size = 1; size <= typed.length / 2; size++)
    if (typed.slice(size) === typed.slice(0, -size) && (size < 8 || weakPassword(typed.slice(0, size), name)))
      return true;
  // “12345678”, “9876543210”, “abcdefgh”: always one up, or always one down. After 9 comes 0.
  const steps = [...typed].slice(1).map((letter, i) => letter.charCodeAt(0) - typed.charCodeAt(i));
  return [1, -1].some(way => steps.every(step => step === way || step === -9 * way));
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
