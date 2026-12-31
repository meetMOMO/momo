import { LinkError } from './errors.js';

// A face is six pictures of 412 × 412 in one file: idle, blink, listen, think, speak, sleep. RolePack.h in the firmware
// reads it. An empty picture means the first one.
const pictures = 6;
export function checkFace(pack: Uint8Array) {
  const view = new DataView(pack.buffer, pack.byteOffset, pack.byteLength);
  const wrong = () => new LinkError('invalid');
  if (pack.length < 4 + 4 * pictures || pack.length > 512 * 1024) throw wrong();
  if (String.fromCharCode(...pack.subarray(0, 4)) !== 'RLP1') throw wrong();
  let size = 4 + 4 * pictures;
  for (let i = 0; i < pictures; i++) {
    const length = view.getUint32(4 + 4 * i, true);
    if (length > 128 * 1024 || (!i && !length)) throw wrong();
    size += length;
  }
  if (size !== pack.length) throw wrong();
  return { crc: crc32(pack) };
}
export function crc32(bytes: Uint8Array) {
  let sum = ~0;
  for (const byte of bytes) {
    sum ^= byte;
    for (let i = 0; i < 8; i++) sum = (sum >>> 1) ^ (sum & 1 ? 0xedb88320 : 0);
  }
  return ~sum >>> 0;
}
