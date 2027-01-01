// Looks for a recording of fake-ears.mjs and for what was said in it, however somebody wrote them down. Sound that went
// through a lossy format such as Opus cannot be found by what it holds, only by the kind of file. What has no head either
// is left to the drill, which also looks at how much everything grew.
import { lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { rate } from './fake-ears.mjs';

const raw = numbers => Buffer.from(numbers.buffer, numbers.byteOffset, numbers.byteLength);
// The bytes as they are, as in a `bytea` of a dump, and in base64. That has three ways to write them, depending on how
// much stands before them, and two alphabets.
function written(what, how, bytes) {
  const base64 = [0, 1, 2]
    .map(skip => bytes.subarray(skip, bytes.length - ((bytes.length - skip) % 3)).toString('base64'))
    .flatMap(text => [text, text.replaceAll('+', '-').replaceAll('/', '_')]);
  return [
    { what, how, bytes },
    { what, how: `${how}，十六进制`, bytes: Buffer.from(bytes.toString('hex')) },
    ...[...new Set(base64)].map(text => ({ what, how: `${how}，base64`, bytes: Buffer.from(text) }))
  ];
}
export function soundOf(unit, what) {
  const noise = unit.slice(0, 4);
  const whole = Int16Array.from(unit.slice(0, 8), sample => Math.floor(sample * 32_768));
  const level = unit.at(-1);
  return [
    ...written(what, '原来的采样', raw(noise)),
    ...written(what, '换过采样率', raw(new Float32Array(8).fill(level))),
    ...written(what, '16 位采样', raw(whole)),
    ...written(what, '16 位采样，高位在前', raw(whole.slice()).swap16()),
    // Rounding may be off by one.
    ...[-1, 0, 1].flatMap(off =>
      written(what, '16 位采样，换过采样率', raw(new Int16Array(12).fill(level * 32_768 + off)))
    ),
    // As JSON writes samples, or a buffer, and as Node prints one.
    { what, how: '写成小数', bytes: Buffer.from(String(noise[0])) },
    { what, how: '写成整数', bytes: Buffer.from(raw(noise).join(',')) },
    { what, how: '16 位采样，写成整数', bytes: Buffer.from(whole.join(',')) },
    { what, how: '打印出来', bytes: Buffer.from(raw(noise).toString('hex').replace(/..\B/g, '$& ')) }
  ];
}
// Twelve of its letters. They are the same in every character set and need no escape in JSON or an address.
export const wordsOf = (sentence, what) => [
  ...written(what, '原样', Buffer.from(sentence.slice(0, 12))),
  { what, how: 'UTF-16', bytes: Buffer.from(sentence.slice(0, 12), 'utf16le') }
];
export const soundFiles = [
  ...written('声音文件', 'WAV', Buffer.from('WAVEfmt ')),
  ...written('声音文件', 'Opus', Buffer.from('OpusHead')),
  { what: '声音文件', how: 'Ogg', bytes: Buffer.from('OggS\0\x02') },
  { what: '声音文件', how: 'WebM', bytes: Buffer.from('\x42\x82\x84webm', 'latin1') },
  { what: '声音文件', how: 'FLAC', bytes: Buffer.from('fLaC\0\0\0\x22') }
];
// gzip, zstd, zip and a dump that is packed. Nobody can say what is in them.
const packed = ['1f8b', '28b52ffd', '504b0304', '5047444d50'].map(head => Buffer.from(head, 'hex'));

// The same voice at another rate, and as a sound file with 16 bits.
export const resampled = (unit, to, seconds = 1) =>
  Float32Array.from({ length: seconds * to }, (_, i) => {
    const at = (i * rate) / to;
    const [one, next] = [unit[Math.floor(at) % unit.length], unit[Math.ceil(at) % unit.length]];
    return one + (next - one) * (at % 1);
  });
export function wav(unit, to, seconds) {
  const sound = Int16Array.from(resampled(unit, to, seconds), sample => Math.round(sample * 32_767));
  const head = Buffer.from('RIFF....WAVEfmt ....................data....');
  for (const [at, value] of Object.entries({
    4: 36 + sound.byteLength,
    16: 16,
    20: 0x1_0001,
    24: to,
    28: to * 2,
    32: 0x10_0002,
    40: sound.byteLength
  }))
    head.writeUInt32LE(value, Number(at));
  return Buffer.concat([head, Buffer.from(sound.buffer)]);
}

// What is in there, and how the first of it is written.
export function search(needles, bytes) {
  const found = new Map();
  for (const { what, how, bytes: needle } of needles)
    if (!found.has(what) && bytes.includes(needle)) found.set(what, how);
  if (packed.some(head => bytes.subarray(0, head.length).equals(head))) found.set('压缩过的文件', '查不了里面');
  return found;
}

// Every file below a folder. Links are left alone: the folder of PostgreSQL has one that leads to itself.
export function* files(folder, except) {
  for (const entry of readdirSync(folder)) {
    const path = join(folder, entry);
    if (path === except) continue;
    const kind = lstatSync(path);
    if (kind.isDirectory()) yield* files(path, except);
    else if (kind.isFile()) yield path;
  }
}
// The log PostgreSQL writes ahead comes in pages, whose heads may cut through a record.
export function unpaged(log) {
  const pages = [];
  for (let at = 0; at < log.length; at += 8192)
    pages.push(log.subarray(at + (log.readUInt16LE(at + 2) & 2 ? 40 : 24), at + 8192));
  return Buffer.concat(pages);
}
// Each column of a plain dump by itself, and then the rest of it.
export function* columns(dump) {
  const rest = [];
  let table, names, cells;
  for (const line of dump.toString('latin1').split('\n')) {
    const start = /^COPY (\S+) \((.+)\) FROM stdin;$/.exec(line);
    if (start) {
      [, table] = start;
      names = start[2].split(', ');
      cells = names.map(() => []);
    } else if (table && line === '\\.') {
      for (const [i, name] of names.entries()) yield [`${table}.${name}`, Buffer.from(cells[i].join('\n'), 'latin1')];
      table = undefined;
    } else if (table) line.split('\t').forEach((cell, i) => cells[i].push(cell));
    else rest.push(line);
  }
  yield ['其余部分', Buffer.from(rest.join('\n'), 'latin1')];
}
