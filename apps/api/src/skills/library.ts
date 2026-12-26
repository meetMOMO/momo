import { readFileSync } from 'node:fs';
import { setImmediate as breathe } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import type { Song } from '@meetmomo/momo-core';
import { frameMs, frameSamples, speakRate, opusPlayer } from '../voice/opus.js';
import { readOgg } from './ogg.js';

// Where songs come from (MOMO-US-702). Today that is a folder with a few of our own. What a user uploads will be another
// library with the same three questions, so neither the player nor a device has to know the difference.
export type Library = {
  // Everything this person may play, in the order it is listed.
  songs(user: string): Promise<Song[]>;
  // One of them, as Opus packets of 60 ms and as the whole Ogg file.
  sound(user: string, id: string): Promise<{ packets: Uint8Array[]; file: Uint8Array } | undefined>;
};

const listed = z.array(
  z.strictObject({
    id: z.string().regex(/^[a-z0-9-]{1,40}$/),
    title: z.string().min(1).max(60),
    names: z.array(z.string().min(1).max(60)).default([]),
    file: z.string().regex(/^[\w-]+\.ogg$/)
  })
);
export const demoFolder = fileURLToPath(new URL('../../music/', import.meta.url));
// Read once, when the program starts, so that a file that cannot be played is noticed there and not in a call.
export function demoLibrary(folder = demoFolder): Library {
  const entries = listed.parse(JSON.parse(readFileSync(`${folder}songs.json`, 'utf8')));
  const sounds = new Map<string, { packets: Uint8Array[]; file: Uint8Array }>();
  const songs: Song[] = [];
  for (const { file, ...about } of entries) {
    const data = readFileSync(folder + file);
    const packets = readOgg(data);
    sounds.set(about.id, { packets, file: data });
    songs.push({ ...about, ms: packets.length * frameMs });
  }
  return { songs: async () => songs, sound: async (_, id) => sounds.get(id) };
}

// For a browser that cannot play Ogg, such as an older Safari.
export function wavOf(packets: Uint8Array[]): { size: number; body: ReadableStream<Uint8Array> } {
  const bytes = packets.length * frameSamples * 2;
  const head = Buffer.alloc(44);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(36 + bytes, 4);
  head.write('WAVEfmt ', 8, 'latin1');
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(speakRate, 24);
  head.writeUInt32LE(speakRate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36, 'latin1');
  head.writeUInt32LE(bytes, 40);
  async function* parts() {
    const decode = opusPlayer();
    yield head;
    // Other people's calls go on in between.
    for (let i = 0; i < packets.length; i += 32) {
      yield Buffer.concat(packets.slice(i, i + 32).map(decode));
      await breathe();
    }
  }
  return { size: 44 + bytes, body: ReadableStream.from<Uint8Array>(parts()) };
}
