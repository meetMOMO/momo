import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { inspect } from 'node:util';
import { gzipSync, zstdCompressSync } from 'node:zlib';
import { selfHostedTranscribe } from '../apps/api/dist/chat/local-voice.js';
import { chatTranscription } from '../packages/llm/dist/index.js';
import { fakeEars, rate, recording, sentence, voice } from './fake-ears.mjs';
import { columns, files, resampled, search, soundFiles, soundOf, unpaged, wav, wordsOf } from './trace-search.mjs';

// MOMO-US-405 AC4: what the server drill looks for recordings with. The drill itself needs Docker (`pnpm test:server`).
const unit = voice();
const pcm = recording(unit, 'sent', 2);
const text = sentence(pcm);
const needles = [...soundOf(unit, 'sound'), ...wordsOf(text, 'words'), ...soundFiles];
// Any place in the sound, as when only a part of it was kept or something stands before it.
const noise = length => Buffer.concat([Buffer.from('-'), randomBytes(length)]);
const around = bytes => [50, 51, 52].map(before => Buffer.concat([noise(before), bytes, noise(50)]));
const ways = {
  raw: bytes => bytes,
  base64: bytes => Buffer.from(bytes.toString('base64')),
  'base64 for addresses': bytes => Buffer.from(bytes.toString('base64url')),
  hexadecimal: bytes => Buffer.from(bytes.toString('hex'))
};
const found = bytes => [...search(needles, bytes).keys()].sort();

test('a recording is found as the page, a service or a file holds it', async () => {
  const samples = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.length / 4);
  const whole = scale => Buffer.from(Int16Array.from(samples, sample => Math.round(sample * scale)).buffer);
  const sounds = {
    page: pcm,
    'a part of it': pcm.subarray(1234, 1234 + rate),
    'times 32767': whole(32_767),
    'times 32768': whole(32_768),
    'the other byte first': whole(32_767).swap16()
  };
  for (const to of [8000, 22_050, 24_000, 48_000]) {
    sounds[`${to} a second`] = Buffer.from(resampled(unit, to).buffer);
    sounds[`${to} a second, as a file`] = wav(unit, to);
  }
  for (const [name, sound] of Object.entries(sounds))
    for (const [way, write] of Object.entries(ways))
      for (const bytes of around(sound)) assert.ok(found(write(bytes)).includes('sound'), `${name}, ${way}`);
  for (const written of [
    JSON.stringify([...samples.subarray(0, 2000)]),
    JSON.stringify([...Int16Array.from(samples.subarray(0, 2000), sample => Math.round(sample * 32_767))]),
    JSON.stringify({ body: pcm.subarray(0, 8000) }),
    inspect(pcm),
    inspect(samples)
  ])
    assert.deepEqual(found(Buffer.from(written)), ['sound']);

  let sent;
  const service = chatTranscription({
    baseUrl: 'https://dashscope.example.com/v1',
    apiKey: 'stand-in-key',
    model: 'stand-in',
    send: async (_, { body }) => {
      sent = body;
      return Response.json({ choices: [{ finish_reason: 'stop', message: { content: text } }] });
    }
  });
  assert.equal((await service.transcribe(pcm, AbortSignal.timeout(5000))).text, text);
  assert.deepEqual(found(Buffer.from(sent)), ['sound', '声音文件']);
});

test('the words are found in every way of writing, and nothing is found where nothing is', () => {
  const quoted = JSON.stringify({ text }).replace(/[^\0-\x7f]/g, c => `\\u${c.charCodeAt(0).toString(16)}`);
  for (const words of [text, quoted, encodeURIComponent(text)])
    for (const [way, write] of Object.entries(ways))
      for (const bytes of around(Buffer.from(words))) assert.deepEqual(found(write(bytes)), ['words'], way);
  assert.deepEqual(found(Buffer.from(text, 'utf16le')), ['words']);
  const other = voice();
  for (const clean of [
    noise(4 << 20),
    Buffer.alloc(1 << 20),
    Buffer.alloc(1 << 20, 0xff),
    Buffer.from('没有录音的日志\n'.repeat(1000)),
    recording(other, 'sent', 2),
    Buffer.from(sentence(recording(other)))
  ])
    assert.deepEqual(found(clean), []);
  for (const pack of [gzipSync, zstdCompressSync]) assert.deepEqual(found(pack(pcm)), ['压缩过的文件']);
  for (const head of ['OpusHead', 'OggS\0\x02', 'fLaC\0\0\0\x22'])
    assert.deepEqual(found(Buffer.concat([noise(9), Buffer.from(head), noise(99)])), ['声音文件']);
});

test('what PostgreSQL wrote is taken apart', () => {
  // A record that goes on over two pages. The first page of a file has the longer head.
  const record = randomBytes(8152 + 8168);
  const head = (length, info) => {
    const bytes = randomBytes(length);
    bytes.writeUInt16LE(info, 2);
    return bytes;
  };
  const log = Buffer.concat([head(40, 2), record.subarray(0, 8152), head(24, 1), record.subarray(8152)]);
  assert.deepEqual(unpaged(log), record);

  const dump = `SET x;\nCOPY public.turns (id, input, "user") FROM stdin;\n1\tone\t\\N\n2\t中\\tb\tme\n\\.\n\nCOPY public.none (id) FROM stdin;\n\\.\nEND\n`;
  assert.deepEqual(
    [...columns(Buffer.from(dump))].map(([name, bytes]) => [name, bytes.toString()]),
    [
      ['public.turns.id', '1\n2'],
      ['public.turns.input', 'one\n中\\tb'],
      ['public.turns."user"', '\\N\nme'],
      ['public.none.id', ''],
      ['其余部分', 'SET x;\n\nEND\n']
    ]
  );
});

test('every file is looked at, and a link that leads to itself does not matter', t => {
  const folder = mkdtempSync(join(tmpdir(), 'momo-files-'));
  t.after(() => rmSync(folder, { recursive: true }));
  for (const name of ['one/two', 'closed/in']) mkdirSync(join(folder, name), { recursive: true });
  for (const name of ['.hidden', 'one/two/file', 'closed/in/file']) writeFileSync(join(folder, name), '');
  symlinkSync('.', join(folder, 'data'));
  assert.deepEqual([...files(folder, join(folder, 'closed'))].sort(), [
    join(folder, '.hidden'),
    join(folder, 'one/two/file')
  ]);
});

test('the stand-in answers as our own recogniser does, and fails in every way it is asked for', async t => {
  const server = await fakeEars(0);
  t.after(() => server.close());
  const origin = `http://127.0.0.1:${server.address().port}`;
  const hear = selfHostedTranscribe(origin);
  const wait = AbortSignal.timeout(5000);
  assert.deepEqual(await hear(pcm, wait), { text });
  await assert.rejects(hear(recording(unit, 'refused', 1), wait), { status: 503 });
  await assert.rejects(hear(recording(unit, 'garbled', 1), wait), { status: 503 });
  const away = new AbortController();
  const waiting = hear(recording(unit, 'cancelled', 1), away.signal);
  const seen = async () => (await fetch(origin)).json();
  while (!(await seen()).waiting) await new Promise(resolve => setTimeout(resolve, 10));
  away.abort();
  await assert.rejects(waiting, { name: 'AbortError' });
  while (!(await seen()).left) await new Promise(resolve => setTimeout(resolve, 10));

  // Half a recording counts for nothing.
  const half = request(`${origin}/transcribe`, { method: 'POST', headers: { 'Content-Length': 100 } });
  half.on('error', () => undefined).write('half');
  await once(half, 'finish', { signal: AbortSignal.timeout(50) }).catch(() => undefined);
  half.destroy();
  assert.deepEqual(await seen(), { heard: 4, waiting: 1, left: 1 });
});
