import { p256 } from '@noble/curves/nist.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { concat, hex, unhex, utf8 } from './bytes.js';

// RFC 9382 with P-256, SHA-256, HKDF and HMAC. Two sides that know the same six digits end up with the same secret. Who
// listens learns nothing about the digits, and who pretends can try one guess for each run. The phone is A, the display
// is B.
const { Point } = p256;
type Point = InstanceType<typeof Point>;
const order = Point.Fn.ORDER;
// From the RFC, section 6.
const M = Point.fromBytes(unhex('02886e2f97ace46e55ba9dd7242579f2993b64e16ef3dcab95afd497333d8fa12f'));
const N = Point.fromBytes(unhex('03d8bbd6c639c62937b04d997f38c3770719c629d7014d49a24b4f98baa1292b49'));

const big = (bytes: Uint8Array) => BigInt(`0x${hex(bytes)}`);
// 48 bytes, so that the remainder is as good as evenly spread.
export const scalar = (random: Uint8Array) => (big(random) % (order - 1n)) + 1n;
export const codeScalar = (code: string, id: Uint8Array, display: Uint8Array) =>
  big(hkdf(sha256, utf8(code), concat(id, display), utf8('momo display code'), 48)) % order;

const bytes32 = (value: bigint) =>
  Uint8Array.from(value.toString(16).padStart(64, '0').match(/../g)!, pair => parseInt(pair, 16));
function counted(part: Uint8Array) {
  const size = new Uint8Array(8);
  new DataView(size.buffer).setUint32(0, part.length, true);
  return concat(size, part);
}

export type Names = { a: Uint8Array; b: Uint8Array };
export function spake2(side: 'a' | 'b', w: bigint, secret: bigint, names: Names) {
  const [mine, other] = side === 'a' ? [M, N] : [N, M];
  const share = Point.BASE.multiply(secret).add(mine.multiply(w)).toBytes(false);
  return {
    share,
    // Throws when the other side sent something that is no point of the curve.
    finish(theirs: Uint8Array) {
      if (theirs.length !== 65 || theirs[0] !== 4) throw new Error('not a point');
      const point = Point.fromBytes(theirs);
      point.assertValidity();
      const shared = point.subtract(other.multiply(w)).multiply(secret).toBytes(false);
      const [pa, pb] = side === 'a' ? [share, theirs] : [theirs, share];
      const transcript = concat(...[names.a, names.b, pa, pb, shared, bytes32(w)].map(counted));
      const digest = sha256(transcript);
      const confirm = hkdf(sha256, digest.subarray(16), undefined, utf8('ConfirmationKeys'), 32);
      return {
        secret: digest.subarray(0, 16),
        a: hmac(sha256, confirm.subarray(0, 16), transcript),
        b: hmac(sha256, confirm.subarray(16), transcript)
      };
    }
  };
}
