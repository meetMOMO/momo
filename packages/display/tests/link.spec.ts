import { randomBytes } from 'node:crypto';
import { expect, test } from 'vitest';
import { concat, hex, text } from '../src/bytes.ts';
import { assembler, split } from '../src/frames.ts';
import { displayId, openLink, crc32 } from '../src/index.ts';
import { sessionSecret } from '../src/keys.ts';
import { fakeDisplay } from '../src/testing.ts';

const random = (count: number) => new Uint8Array(randomBytes(count));
const token = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0In0.c2lnbmF0dXJl';
const wrongOf = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');

test('627.1 · 消息切成小段再拼回来，丢了一段就不要这条消息', () => {
  for (const size of [1, 18, 19, 20, 38, 1200]) {
    const message = random(size);
    const collect = assembler();
    const parts = split(message, 20);
    expect(parts.every(part => part.length <= 20)).toBe(true);
    expect(parts.map(part => collect(part)).at(-1)).toEqual(message);
  }
  const collect = assembler();
  const parts = split(random(100), 20);
  expect(parts.filter((_, i) => i !== 2).map(part => collect(part))).not.toContainEqual(expect.any(Uint8Array));
  // Longer than any message may be.
  expect(split(random(1201), 182).map(part => collect(part))).not.toContainEqual(expect.any(Uint8Array));
});

test('627.2 · 列表里的圆屏不用数字，服务器给的钥匙只对这一次连接有效', async () => {
  const display = fakeDisplay({ random, token });
  const link = await openLink(display.connect(), random);
  expect(link.about).toMatchObject({ id: display.id, linked: true, firmware: '0.11.0' });
  const secret = sessionSecret(token, link.about.id, link.random.phone, link.random.display);
  await link.prove(secret);
  expect(display.code).toBeUndefined();
  expect(await link.request('state')).toMatchObject({ link: 'linked' });
  link.close();
  const again = await openLink(display.connect(), random);
  await expect(again.prove(secret)).rejects.toMatchObject({ code: 'code' });
});

test('627.2 · 冒充的圆屏拿不到任何东西', async () => {
  const real = fakeDisplay({ random, token });
  // It says that it is the real one but does not have its token.
  const pretender = fakeDisplay({ random, token: 'another-token-of-somebody-else-000000' });
  expect(pretender.id).toBe(real.id);
  const link = await openLink(pretender.connect(), random);
  await expect(link.prove(sessionSecret(token, real.id, link.random.phone, link.random.display))).rejects.toThrow();
  await expect(link.request('join', { name: 'Home', secret: 'password' })).rejects.toMatchObject({ code: 'closed' });
  expect(pretender.asked).toEqual([]);
});

test('627.3 · 新圆屏输对六位数字才能控制，错三次就收起数字', async () => {
  const display = fakeDisplay({ random });
  const link = await openLink(display.connect(), random);
  await expect(link.request('state')).rejects.toMatchObject({ code: 'closed' });
  expect(await link.showCode()).toBe(60);
  const code = display.code!;
  await expect(link.enterCode(wrongOf(code))).rejects.toMatchObject({ code: 'code' });
  await link.enterCode(code);
  expect(await link.request('state')).toMatchObject({ link: 'off' });
  link.close();

  const other = await openLink(display.connect(), random);
  await other.showCode();
  for (let i = 0; i < 3; i++)
    await expect(other.enterCode(wrongOf(display.code!))).rejects.toMatchObject({ code: 'code' });
  await expect(other.enterCode('000000')).rejects.toMatchObject({ code: 'blocked' });
  await expect(other.showCode()).rejects.toMatchObject({ code: 'blocked' });
});

test('627.4 · 空中听不到 Wi-Fi 的名字和密码，改过的消息不被接受', async () => {
  const display = fakeDisplay({ random });
  const wire = display.connect();
  const link = await openLink(wire, random);
  await link.showCode();
  await link.enterCode(display.code!);
  await link.request('join', { name: 'Home', secret: 'password' });
  const air = text(concat(...display.air));
  for (const secret of ['Home', 'password', 'join']) expect(air).not.toContain(secret);
  await expect(link.request('join', { name: 'Home', secret: 'wrong-password' })).rejects.toMatchObject({
    code: 'rejected'
  });
  // Somebody nearby repeats what was sent before.
  const repeated = display.air.findLast(message => message[0] === 0x10 && message.length > 40)!;
  for (const part of split(repeated, 20)) await wire.write(part, true);
  await expect(link.request('state')).rejects.toMatchObject({ code: 'closed' });
  expect(link.open).toBe(false);
});

test('627.6 · 角色图片按顺序送到，中途断开会说明', async () => {
  const picture = concat(Uint8Array.of(0xff, 0xd8), random(30_000), Uint8Array.of(0xff, 0xd9));
  const head = new Uint8Array(28);
  head.set([0x52, 0x4c, 0x50, 0x31]);
  new DataView(head.buffer).setUint32(4, picture.length, true);
  const pack = concat(head, picture);
  const display = fakeDisplay({ random });
  const link = await openLink(display.connect(), random);
  await link.showCode();
  await link.enterCode(display.code!);
  const seen: number[] = [];
  await link.face(pack, part => seen.push(part));
  expect(display.face).toEqual(pack);
  expect(display.state.face).toMatchObject({ crc: crc32(pack), size: pack.length });
  expect(seen.at(-1)).toBe(1);
  await expect(link.face(random(100))).rejects.toMatchObject({ code: 'invalid' });
  const sending = link.face(pack, part => part > 0.3 && display.unplug());
  await expect(sending).rejects.toMatchObject({ code: 'closed' });
});

test('627.1 · 编号由网络地址和圆屏自己的编号算出，两边一致', () => {
  const id = displayId('AA:BB:CC:DD:EE:FF', '7C1F1A52-8F0E-4E6E-9D7C-0A5F3B1C2D3E');
  expect(id).toBe(displayId('aa:bb:cc:dd:ee:ff', '7c1f1a52-8f0e-4e6e-9d7c-0a5f3b1c2d3e'));
  expect(id).toMatch(/^[0-9a-f]{16}$/);
  expect(hex(Uint8Array.of(1, 255))).toBe('01ff');
});
