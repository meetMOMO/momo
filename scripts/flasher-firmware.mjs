// Puts a build of the round display (momo_esp32) next to the page that installs it.
//   node scripts/flasher-firmware.mjs [build folder]
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const digest = (kind, data) => createHash(kind).update(data).digest('hex');
const print = (offset, data) => ({ offset, size: data.length, md5: digest('md5', data) });

// The number that the header of an image has for its chip.
const chips = { 9: 'ESP32-S3' };
const names = { 0x0: 'bootloader', 0x8000: 'partitions', 0xe000: 'boot-app' };
const boards = { MOMO146: { id: 'momo146', name: 'Waveshare ESP32-S3-Touch-LCD-1.46' } };

/** Where a partition begins, from the table itself. */
export function partition(table, label) {
  for (let at = 0; table.readUInt16LE(at) === 0x50aa; at += 32)
    if (table.toString('latin1', at + 12, at + 28).replace(/\0.*$/s, '') === label) return table.readUInt32LE(at + 4);
  throw new Error(`分区表里没有 ${label}`);
}

/** The entry of index.json, and the file for each of its parts. `read` gives a file of the build. */
export function pack(read) {
  const [options, ...lines] = read('flash_args').toString().trim().split('\n');
  const flash = Number(/--flash-size (\d+)MB/.exec(options)?.[1]);
  const files = lines.map(line => line.split(' ')).map(([offset, file]) => ({ offset: Number(offset), file }));
  const at = offset => {
    const found = files.find(part => part.offset === offset);
    if (!found) throw new Error(`flash_args 里没有 0x${offset.toString(16)}`);
    return read(found.file);
  };
  const chip = chips[at(0).readUInt16LE(12)];
  // The firmware prints this line itself, so it cannot be of another build.
  const [, model, version] = /(MOMO\d+) v(\d+\.\d+\.\d+[\w.-]*)/.exec(at(0x10000).toString('latin1')) ?? [];
  if (!flash || !chip || !boards[model]) throw new Error(`不认识的固件：${model} ${chip} ${flash} MB`);
  const board = boards[model];
  const parts = files.map(({ offset, file }) => {
    const data = read(file);
    const path = `${board.id}/${version}/${names[offset] ?? 'app'}.bin`;
    return { file, part: { path, offset, size: data.length, sha256: digest('sha256', data) } };
  });
  // RoleDevice.h takes the store with its marker or entirely blank, and nothing else. Whole words, as flash is read.
  const store = partition(at(0x8000), 'ffat');
  const marker = Buffer.from('MOMO-ROLE-BANKS-V1\0\xff', 'latin1');
  return {
    files: parts.map(({ file, part }) => [file, part.path]),
    entry: {
      ...board,
      chip,
      flash,
      version,
      parts: parts.map(({ part }) => part),
      layout: print(0x8000, at(0x8000)),
      store: [print(store, marker), print(store, Buffer.alloc(259 * 4096, 0xff))]
    }
  };
}

if (import.meta.main) {
  const build = resolve(process.argv[2] ?? join(root, '../momo_esp32/.work/build'));
  const to = join(root, 'apps/website/public/firmware');
  const { entry, files } = pack(name => readFileSync(join(build, name)));
  rmSync(to, { recursive: true, force: true });
  mkdirSync(join(to, entry.id, entry.version), { recursive: true });
  for (const [file, path] of files) cpSync(join(build, file), join(to, path));
  writeFileSync(join(to, 'index.json'), `${JSON.stringify({ boards: [entry] }, null, 2)}\n`);
  console.log(`${entry.name}，固件 ${entry.version}，已放到 apps/website/public/firmware。`);
}
