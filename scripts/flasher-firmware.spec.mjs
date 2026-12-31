import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { pack, partition } from './flasher-firmware.mjs';

const row = (label, offset) => {
  const bytes = Buffer.alloc(32);
  bytes.writeUInt16LE(0x50aa);
  bytes.writeUInt32LE(offset, 4);
  bytes.write(label, 12);
  return bytes;
};
const table = Buffer.concat([row('nvs', 0x9000), row('ffat', 0x610000), Buffer.alloc(64, 0xff)]);
const bootloader = Buffer.alloc(64);
bootloader.writeUInt16LE(9, 12);
const build = {
  flash_args:
    '--flash-mode dio --flash-freq 80m --flash-size 16MB\n0x0 b.bin\n0x8000 p.bin\n0xe000 boot_app0.bin\n0x10000 a.bin\n',
  'b.bin': bootloader,
  'p.bin': table,
  'boot_app0.bin': Buffer.alloc(16, 1),
  'a.bin': Buffer.from('....MOMO146 v0.10.0 role=%u')
};
const read = files => name => Buffer.from(files[name]);

test('清单里的版本、芯片、地址和校验值都取自固件本身', () => {
  const { entry, files } = pack(read(build));
  assert.equal(entry.version, '0.10.0');
  assert.equal(entry.chip, 'ESP32-S3');
  assert.equal(entry.flash, 16);
  assert.deepEqual(
    entry.parts.map(({ offset, path }) => [offset, path]),
    [
      [0, 'momo146/0.10.0/bootloader.bin'],
      [0x8000, 'momo146/0.10.0/partitions.bin'],
      [0xe000, 'momo146/0.10.0/boot-app.bin'],
      [0x10000, 'momo146/0.10.0/app.bin']
    ]
  );
  assert.equal(entry.parts[3].sha256, createHash('sha256').update(build['a.bin']).digest('hex'));
  assert.deepEqual(files[3], ['a.bin', 'momo146/0.10.0/app.bin']);
  assert.deepEqual(
    entry.store.map(({ offset, size }) => [offset, size]),
    [
      [0x610000, 20],
      [0x610000, 259 * 4096]
    ]
  );
});
test('不认识的固件不打包', () => {
  assert.throws(() => pack(read({ ...build, 'a.bin': 'something else' })), /不认识/);
  assert.throws(() => pack(read({ ...build, 'b.bin': Buffer.alloc(64) })), /不认识/);
  assert.throws(() => partition(table, 'app0'), /没有 app0/);
});
