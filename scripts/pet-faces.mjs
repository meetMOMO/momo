import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { root } from './workspace.mjs';

// Draws the faces of the desktop pet for the round display (MOMO-US-626) and packs them for its firmware, which is in
// the momo_esp32 repository:
//   node scripts/pet-faces.mjs [folder]
// The phone app and the web page carry the same pack and put it on a display over Bluetooth (MOMO-US-627). After the
// cat changed:
//   node scripts/pet-faces.mjs --app
// Needs the browser of the tests: pnpm --dir apps/web exec playwright install chromium

// RolePack.h there: six pictures of 412 × 412, at most 128 KiB each and 512 KiB together.
export const side = 412;
export const names = ['idle', 'blink', 'listen', 'think', 'speak', 'sleep'];
const largest = 128 * 1024;
const limit = 512 * 1024;

export function pack(pictures) {
  if (pictures.length !== names.length) throw new Error(`要正好 ${names.length} 张图`);
  pictures.forEach((picture, i) => {
    if (picture.length > largest) throw new Error(`${names[i]} 有 ${picture.length} 字节，超过了 ${largest}`);
    // Its decoder knows baseline JPEG only.
    if (jpegSize(picture) !== `${side}x${side}`) throw new Error(`${names[i]} 不是 ${side} × ${side} 的基线 JPEG`);
  });
  const head = Buffer.alloc(4 + 4 * names.length);
  head.write('RLP1', 'latin1');
  pictures.forEach((picture, i) => head.writeUInt32LE(picture.length, 4 + 4 * i));
  const made = Buffer.concat([head, ...pictures]);
  if (made.length > limit) throw new Error(`一共 ${made.length} 字节，超过了 ${limit}`);
  return made;
}

function jpegSize(file) {
  if (file.readUInt16BE(0) !== 0xffd8 || file.readUInt16BE(file.length - 2) !== 0xffd9) return;
  for (let at = 2; at < file.length - 8; at += 2 + file.readUInt16BE(at + 2)) {
    const marker = file.readUInt16BE(at);
    if (marker === 0xffc0) return `${file.readUInt16BE(at + 7)}x${file.readUInt16BE(at + 5)}`;
    // Tables and comments come before it. Anything else is another kind of JPEG.
    if (![0xffdb, 0xffc4, 0xffdd, 0xfffe].includes(marker) && marker >> 4 !== 0xffe) return;
  }
}

export function crc32(bytes) {
  let sum = ~0;
  for (const byte of bytes) {
    sum ^= byte;
    for (let i = 0; i < 8; i++) sum = (sum >>> 1) ^ (sum & 1 ? 0xedb88320 : 0);
  }
  return ~sum >>> 0;
}

// The part of the flash where the firmware keeps the pack, as RoleDevice.h lays it out: a mark, then two banks. The
// second one stays empty, so that an older pack in there does not win.
const sector = 4096;
export const flashAddress = 0x610000; // ffat of app3M_fat9M_16MB
export function flashImage(made) {
  const image = Buffer.alloc(sector + 2 * (sector + limit), 0xff);
  image.write('MOMO-ROLE-BANKS-V1\0', 'latin1');
  const head = Buffer.alloc(20);
  head.write('ROL1', 'latin1');
  head.writeUInt32LE(1, 4);
  head.writeUInt32LE(made.length, 8);
  head.writeUInt32LE(crc32(made), 12);
  head.writeUInt32LE(crc32(head.subarray(0, 16)), 16);
  head.copy(image, sector);
  made.copy(image, 2 * sector);
  return image;
}

// As a module, because neither the phone nor the page needs a loader for that.
const embedded = made => `// Made by scripts/pet-faces.mjs --app. The six faces of Momo for the round display.
const pack =
  '${made.toString('base64')}';
// Hermes has no Uint8Array.fromBase64.
export const momoFace = () => Uint8Array.from(atob(pack), letter => letter.charCodeAt(0));
`;

export const bytesOf = url => Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');

// Runs `draw` on an empty page that can import the sources of the web app. Shared with pet-icon.mjs.
export async function inBrowser(draw, input) {
  const web = join(root, 'apps/web');
  const { chromium } = createRequire(join(web, 'package.json'))('@playwright/test');
  const { createServer } = await import(createRequire(join(web, 'package.json')).resolve('vite'));
  const server = await createServer({
    root: web,
    configFile: false,
    logLevel: 'warn',
    // Apart from a development server that may be running.
    cacheDir: 'node_modules/.vite/faces',
    optimizeDeps: { include: ['three', 'three/addons/loaders/GLTFLoader.js'] },
    server: { host: '127.0.0.1', port: 0 }
  });
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  try {
    await server.listen();
    const page = await browser.newPage();
    // An empty page of its own, so that the app does not start.
    await page.route('**/faces', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
    await page.goto(`${server.resolvedUrls.local[0]}faces`);
    return await page.evaluate(draw, input);
  } finally {
    await browser.close();
    await server.close();
  }
}

if (import.meta.main) {
  const app = process.argv[2] === '--app';
  const folder = resolve((!app && process.argv[2]) || join(root, 'apps/web/dist-faces'));
  const drawn = await inBrowser(
    async ([side, quality]) => {
      const { drawFaces } = await import('/src/pet/round.ts');
      return drawFaces(side, quality);
    },
    [side, 0.92]
  );
  const pictures = drawn.map(bytesOf);
  const made = pack(pictures);
  mkdirSync(folder, { recursive: true });
  pictures.forEach((picture, i) => writeFileSync(join(folder, `${names[i]}.jpg`), picture));
  writeFileSync(join(folder, 'momo.rlp1'), made);
  writeFileSync(join(folder, 'momo-flash.bin'), flashImage(made));
  console.log(`${folder}：${names.length} 张表情，角色包 ${Math.round(made.length / 1024)} KB`);
  if (app) {
    const file = join(root, 'packages/display/src/face.ts');
    writeFileSync(file, embedded(made));
    console.log(`App 和网页自带的一份：${file}`);
  }
  const image = join(folder, 'momo-flash.bin');
  console.log(`直接写进圆屏：esptool --chip esp32s3 write-flash 0x${flashAddress.toString(16)} "${image}"`);
}
