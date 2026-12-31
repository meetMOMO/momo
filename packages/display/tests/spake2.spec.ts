import { expect, test } from 'vitest';
import { hex, unhex, utf8 } from '../src/bytes.ts';
import { spake2 } from '../src/spake2.ts';
import vectors from './rfc9382.json' with { type: 'json' };

test.each(vectors)("627.3 · SPAKE2 与 RFC 9382 的例子一致，A='$A' B='$B'", v => {
  const names = { a: utf8(v.A), b: utf8(v.B) };
  const phone = spake2('a', BigInt(`0x${v.w}`), BigInt(`0x${v.x}`), names);
  const display = spake2('b', BigInt(`0x${v.w}`), BigInt(`0x${v.y}`), names);
  expect([hex(phone.share), hex(display.share)]).toEqual([v.pA, v.pB]);
  for (const done of [phone.finish(unhex(v.pB)), display.finish(unhex(v.pA))])
    expect([hex(done.secret), hex(done.a), hex(done.b)]).toEqual([v.Ke, v.Aconf, v.Bconf]);
});
test('627.3 · 不在曲线上的点被拒绝', () => {
  const run = spake2('a', 5n, 7n, { a: utf8(''), b: utf8('') });
  const share = run.share.slice();
  share[64]! ^= 1;
  expect(() => run.finish(share)).toThrow();
  expect(() => run.finish(new Uint8Array(65))).toThrow();
  expect(() => run.finish(share.subarray(0, 33))).toThrow();
});
