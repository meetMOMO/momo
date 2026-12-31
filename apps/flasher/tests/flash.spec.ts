import { randomBytes } from 'node:crypto';
import { afterEach, expect, test, vi } from 'vitest';
import { pack } from '../../../scripts/flasher-firmware.mjs';
import { part, type Board } from '../src/firmware.ts';
import { close, connect, install, type Why } from '../src/flash.ts';
import { Chip } from './chip.ts';

// A build of the firmware, laid out like the real one.
const row = (label: string, offset: number) => {
  const bytes = Buffer.alloc(32);
  bytes.writeUInt16LE(0x50aa);
  bytes.writeUInt32LE(offset, 4);
  bytes.write(label, 12);
  return bytes;
};
const store = 0x610000;
const bootloader = randomBytes(19984);
bootloader.writeUInt16LE(9, 12);
const build: Record<string, Buffer> = {
  flash_args: Buffer.from('--flash-size 16MB\n0x0 b\n0x8000 p\n0xe000 o\n0x10000 a\n'),
  b: bootloader,
  p: Buffer.concat([row('nvs', 0x9000), row('ffat', store), Buffer.alloc(3072 - 64, 0xff)]),
  o: randomBytes(8192),
  a: Buffer.concat([Buffer.from('MOMO146 v0.10.0 '), randomBytes(150_000)])
};
const board: Board = pack((name: string) => build[name]).entry;
const files = [build.b, build.p, build.o, build.a].map(data => new Uint8Array(data));
const expectInstalled = (chip: Chip) =>
  board.parts.forEach(({ offset, size }, i) =>
    expect(Buffer.compare(chip.flash.subarray(offset, offset + size), files[i])).toBe(0)
  );

const open = (chip: Chip) => connect(chip as unknown as SerialPort, board, () => {});
const why = (problem: Promise<unknown>): Promise<Why | undefined> =>
  problem.then(
    () => undefined,
    error => error.why ?? error.message
  );
/** One that has been in use: its Wi-Fi, its marker and a character. */
function used() {
  const chip = new Chip();
  chip.flash.set(randomBytes(0x5000), 0x9000);
  chip.flash.set(build.p, 0x8000);
  chip.flash.set(Buffer.from('MOMO-ROLE-BANKS-V1\0'), store);
  chip.flash.set(randomBytes(90_000), store + 4096);
  return chip;
}

test('装过 MOMO 的板子升级后，Wi-Fi 和角色原样保留', async () => {
  const chip = used();
  const before = chip.flash.slice();
  const link = await open(chip);
  expect(link.keeps).toBe(true);
  const seen: [string, number][] = [];
  await install(link, board, files, false, (stage, share) => seen.push([stage, share]));
  await close(link.transport);
  expectInstalled(chip);
  expect(Buffer.compare(chip.flash.subarray(0x9000, 0xe000), before.subarray(0x9000, 0xe000))).toBe(0);
  expect(Buffer.compare(chip.flash.subarray(store), before.subarray(store))).toBe(0);
  expect(chip.running).toBe(true);
  expect(seen[0]).toEqual(['writing', 0]);
  expect(seen.at(-1)).toEqual(['checking', 1]);
  expect(seen.map(([, share]) => share)).toEqual(seen.map(([, share]) => share).toSorted((a, b) => a - b));
});
test('新板子清空后安装，固件以外都是空白', async () => {
  const chip = new Chip();
  chip.flash.set(randomBytes(3_000_000), 0x5000);
  const link = await open(chip);
  expect(link.keeps).toBe(false);
  await install(link, board, files, true, () => {});
  expectInstalled(chip);
  expect(chip.flash.subarray(store).every(byte => byte === 0xff)).toBe(true);
  expect(chip.flash.subarray(0x9000, 0xe000).every(byte => byte === 0xff)).toBe(true);
});
test('分区表相同，但角色区是别的内容时要清空，固件不会接管它', async () => {
  const chip = used();
  chip.flash.set(randomBytes(64), store);
  expect((await open(chip)).keeps).toBe(false);
  // Installed before, and never given a character.
  chip.flash.fill(0xff, store);
  await chip.close();
  expect((await open(chip)).keeps).toBe(true);
});
test('芯片或容量不对的板子不写入', async () => {
  const others: [object, Why][] = [
    [{ id: 5 }, 'chip'],
    [{ size: 0x17 }, 'size'],
    [{ taken: true }, 'busy']
  ];
  for (const [change, reason] of others) {
    const chip = Object.assign(used(), change);
    const before = chip.flash.slice();
    expect(await why(open(chip))).toBe(reason);
    expect(Buffer.compare(chip.flash, before)).toBe(0);
    expect(chip.readable).toBeNull();
  }
});
test('没有回应的板子会放开串口', { timeout: 20_000 }, async () => {
  const chip = Object.assign(new Chip(), { silent: true });
  expect(await why(open(chip))).toBe('silent');
  expect(chip.readable).toBeNull();
});
test('写到一半拔线，或读回来的不一样，都算没有装好', async () => {
  const pulled = await open(Object.assign(new Chip(), { unplugAt: 0x10000 }));
  await expect(install(pulled, board, files, true, () => {})).rejects.toThrow();
  const spoiled = await open(Object.assign(new Chip(), { spoilAt: 0x10000 }));
  await expect(install(spoiled, board, files, true, () => {})).rejects.toThrow(/MD5/);
});

afterEach(() => vi.unstubAllGlobals());
test('下载的固件和清单不一致就不用', async () => {
  vi.stubGlobal('document', { baseURI: 'https://momo.test/' });
  const serve = (data: Uint8Array, status = 200) =>
    vi.stubGlobal('fetch', async () => new Response(new Uint8Array(data), { status }));
  let got = 0;
  serve(files[0]);
  expect(Buffer.compare(await part(board.parts[0], bytes => (got += bytes)), files[0])).toBe(0);
  expect(got).toBe(files[0].length);
  serve(files[0].map((byte, i) => (i === 100 ? byte ^ 1 : byte)));
  await expect(part(board.parts[0], () => {})).rejects.toThrow(/SHA-256/);
  serve(files[0].subarray(1));
  await expect(part(board.parts[0], () => {})).rejects.toThrow(/SHA-256/);
  serve(files[0], 404);
  await expect(part(board.parts[0], () => {})).rejects.toThrow(/404/);
});
