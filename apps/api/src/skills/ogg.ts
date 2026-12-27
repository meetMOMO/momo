// Songs are kept as Ogg Opus files of 24 kHz mono in packets of 60 ms (MOMO-US-702). A device gets those packets as they
// are, so playing costs the server nothing, and a browser can play the file itself. RFC 3533 and RFC 7845.
const table = new Uint32Array(256).map((_, i) => {
  let r = i << 24;
  for (let bit = 0; bit < 8; bit++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
  return r;
});
const checksum = (data: Uint8Array) => {
  let sum = 0;
  for (const byte of data) sum = ((sum << 8) ^ table[((sum >>> 24) ^ byte) & 0xff]!) >>> 0;
  return sum;
};

// Positions in the file count samples at 48 kHz, whatever the sound was recorded with.
const perPacket = 48 * 60;
const skipped = 312;
const serial = 0x6d6f6d6f;
function page(packets: Uint8Array[], position: number, number: number, flags: number) {
  const sizes = packets.flatMap(({ length }) => [...Array<number>(Math.floor(length / 255)).fill(255), length % 255]);
  const head = Buffer.alloc(27 + sizes.length);
  head.write('OggS', 0, 'latin1');
  head.writeUInt8(flags, 5);
  head.writeBigUInt64LE(BigInt(position), 6);
  head.writeUInt32LE(serial, 14);
  head.writeUInt32LE(number, 18);
  head.writeUInt8(sizes.length, 26);
  head.set(sizes, 27);
  const whole = Buffer.concat([head, ...packets]);
  whole.writeUInt32LE(checksum(whole), 22);
  return whole;
}
export function writeOgg(packets: Uint8Array[]): Buffer {
  const head = Buffer.alloc(19);
  head.write('OpusHead', 0, 'latin1');
  head.writeUInt8(1, 8);
  head.writeUInt8(1, 9);
  head.writeUInt16LE(skipped, 10);
  head.writeUInt32LE(24_000, 12);
  const maker = Buffer.from('momo');
  const tags = Buffer.alloc(16 + maker.length);
  tags.write('OpusTags', 0, 'latin1');
  tags.writeUInt32LE(maker.length, 8);
  tags.set(maker, 12);
  const pages = [page([head], 0, 0, 2), page([tags], 0, 1, 0)];
  // About a second each, so that a player finds its way.
  const many = 16;
  for (let i = 0; i < packets.length; i += many) {
    const end = Math.min(i + many, packets.length);
    pages.push(page(packets.slice(i, end), end * perPacket, pages.length, end === packets.length ? 4 : 0));
  }
  return Buffer.concat(pages);
}

// The packets of a file written like the above. Anything else is refused: a device only plays packets of 60 ms.
export function readOgg(file: Uint8Array): Uint8Array[] {
  const data = Buffer.from(file.buffer, file.byteOffset, file.byteLength);
  const packets: Buffer[] = [];
  let open: Buffer[] = [];
  let end = 0;
  for (let offset = 0; offset < data.length;) {
    if (offset + 27 > data.length || data.toString('latin1', offset, offset + 4) !== 'OggS') throw new Error('not Ogg');
    const count = data.readUInt8(offset + 26);
    const sizes = data.subarray(offset + 27, offset + 27 + count);
    end = Number(data.readBigInt64LE(offset + 6));
    let at = offset + 27 + count;
    for (const size of sizes) {
      open.push(data.subarray(at, at + size));
      at += size;
      if (size === 255) continue;
      packets.push(Buffer.concat(open));
      open = [];
    }
    if (at > data.length) throw new Error('cut short');
    offset = at;
  }
  const [head, , ...sound] = packets;
  if (head?.toString('latin1', 0, 8) !== 'OpusHead' || head.readUInt8(9) !== 1) throw new Error('not mono Opus');
  if (!sound.length || end !== sound.length * perPacket) throw new Error('not in packets of 60 ms');
  return sound;
}
