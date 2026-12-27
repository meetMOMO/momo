import assert from 'node:assert/strict';
import test from 'node:test';
import { crc32, flashImage, names, pack, side } from './pet-faces.mjs';

// MOMO-US-626: the pack and its place in the flash, as RolePack.h and RoleDevice.h of the momo_esp32 repository read them.
function jpeg({ bytes = 200, frame = 0xc0, width = side } = {}) {
  const file = Buffer.alloc(bytes, 1);
  file.writeUInt16BE(0xffd8, 0);
  // One table, then the frame.
  Buffer.from([0xff, 0xdb, 0, 4, 0, 0, 0xff, frame, 0, 17, 8]).copy(file, 2);
  file.writeUInt16BE(side, 13);
  file.writeUInt16BE(width, 15);
  file.writeUInt16BE(0xffd9, bytes - 2);
  return file;
}
const pictures = names.map((_, i) => jpeg({ bytes: 200 + i }));

test('626 · 角色包按顺序放六张图，前面写着每张多大', () => {
  const made = pack(pictures);
  assert.equal(made.toString('latin1', 0, 4), 'RLP1');
  let at = 28;
  pictures.forEach((picture, i) => {
    assert.equal(made.readUInt32LE(4 + 4 * i), picture.length);
    assert.deepEqual(made.subarray(at, at + picture.length), picture);
    at += picture.length;
  });
  assert.equal(made.length, at);
});

test('626 · 少一张、太大、尺寸不对、不是基线 JPEG 的都不打包', () => {
  const instead = picture => [picture, ...pictures.slice(1)];
  assert.throws(() => pack(pictures.slice(1)), /正好 6 张/);
  assert.throws(() => pack(instead(jpeg({ bytes: 128 * 1024 + 1 }))), /idle 有 131073 字节/);
  assert.throws(() => pack(instead(jpeg({ width: 411 }))), /idle 不是 412/);
  assert.throws(() => pack(instead(jpeg({ frame: 0xc2 }))), /基线/);
  assert.throws(() => pack(names.map(() => jpeg({ bytes: 100_000 }))), /一共 600028 字节/);
});

test('626 · 写进闪存的内容占满两个角色区，第二个是空的', () => {
  // The check value of CRC-32.
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
  const made = pack(pictures);
  const image = flashImage(made);
  assert.equal(image.length, 259 * 4096);
  assert.equal(image.toString('latin1', 0, 19), 'MOMO-ROLE-BANKS-V1\0');
  const head = image.subarray(4096, 4116);
  assert.equal(head.toString('latin1', 0, 4), 'ROL1');
  assert.deepEqual(
    [4, 8, 12, 16].map(at => head.readUInt32LE(at)),
    [1, made.length, crc32(made), crc32(head.subarray(0, 16))]
  );
  assert.deepEqual(image.subarray(8192, 8192 + made.length), made);
  assert.ok(image.subarray(130 * 4096).every(byte => byte === 0xff));
});
