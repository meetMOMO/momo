import { PassThrough, Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { randomBytes } from 'node:crypto';
import { expect, test } from 'vitest';
import { backupKey, open, seal } from '../dist/seal.js';

// MOMO-US-402: what a backup looks like at rest, and what opening one refuses.
const key = backupKey('ab'.repeat(32));
async function through(work: typeof seal, data: Buffer, size = 1000, secret = key) {
  const parts = [];
  for (let i = 0; i < data.length; i += size) parts.push(data.subarray(i, i + size));
  const out = new PassThrough();
  const done = buffer(out);
  await work(secret, Readable.from(parts), out);
  out.end();
  return done;
}

test('402.6 · 加密后看不到内容，打开后一字不差，分块大小不影响', async () => {
  for (const data of [Buffer.alloc(0), Buffer.from('我说过的话'), randomBytes(200_000)]) {
    const sealed = await through(seal, data);
    if (data.length) expect(sealed.includes(data.subarray(0, 12))).toBe(false);
    for (const size of [1, 7, 16, 65536]) {
      if (data.length > 1000 && size < 16) continue;
      expect((await through(open, sealed, size)).equals(data)).toBe(true);
    }
  }
  const same = Buffer.from('同样的内容');
  expect((await through(seal, same)).equals(await through(seal, same))).toBe(false);
});

test('402.6 · 改动过、不完整、换了密钥或不是备份的文件都打不开', async () => {
  const sealed = await through(seal, Buffer.from('我说过的话'.repeat(100)));
  const changed = Buffer.from(sealed);
  changed[40]! ^= 1;
  await expect(through(open, changed)).rejects.toThrow('改动过');
  await expect(through(open, sealed.subarray(0, -5))).rejects.toThrow('不完整');
  await expect(through(open, sealed.subarray(0, 20))).rejects.toThrow('不完整');
  await expect(through(open, sealed, 1000, backupKey('cd'.repeat(32)))).rejects.toThrow('密钥不对');
  await expect(through(open, Buffer.from('PGDMP'.repeat(100)))).rejects.toThrow('不是 Momo 的备份');
  for (const value of [undefined, '', 'ab', 'AB'.repeat(32)]) expect(() => backupKey(value)).toThrow('64 位');
});
