import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, extname, join } from 'node:path';
import { promisify } from 'node:util';
import { demoFolder } from '../apps/api/dist/skills/library.js';
import { readOgg, writeOgg } from '../apps/api/dist/skills/ogg.js';
import { frameSamples, opusWriter, speakRate } from '../apps/api/dist/voice/opus.js';
import { frames, wholeFile } from '../apps/api/dist/voice/sound.js';

// The songs Momo can play (MOMO-US-702). Build the API first.
//   demo                          writes our own four songs again. They are made by the code below, so they need no licence
//   add <file> <title> [names…]   converts a song you may use and puts it on the list. MP3 and M4A only on a Mac
//   list                          names what is there
const usage = 'node scripts/music.mjs demo | add <文件> <歌名> [别名…] | list';
const listFile = join(demoFolder, 'songs.json');

const rate = speakRate;
// What each instrument does with a note of `f` hertz: t seconds after its beginning, held for `long`.
const tau = 2 * Math.PI;
const instruments = {
  piano: (f, t, long) => {
    let sum = 0;
    for (let h = 1; h <= 6 && f * h < 10_000; h++)
      sum += (Math.exp(-t * (0.9 + 0.7 * h)) / h ** 1.4) * Math.sin(tau * f * h * (1 + 0.0004 * h * h) * t);
    return sum * Math.min(1, t / 0.004) * (t > long ? Math.exp(-(t - long) * 9) : 1);
  },
  box: (f, t) =>
    Math.exp(-t * 2.2) *
    Math.sin(tau * f * t + 1.4 * Math.exp(-t * 7) * Math.sin(tau * f * 3.01 * t)) *
    Math.min(1, t / 0.002),
  pluck: (f, t) =>
    [1, 2, 3, 4, 5].reduce((sum, h) => sum + (Math.exp(-t * (2.5 + 1.6 * h)) / h) * Math.sin(tau * f * h * t), 0) *
    Math.min(1, t / 0.003),
  pad: (f, t, long) => {
    const slow = Math.min(1, t / 0.9) * (t > long ? Math.exp(-(t - long) * 2) : 1);
    return slow * 0.5 * (Math.sin(tau * f * t) + Math.sin(tau * f * 1.003 * t) + 0.25 * Math.sin(tau * f * 2 * t));
  },
  bass: (f, t, long) =>
    Math.min(1, t / 0.01) *
    Math.exp(-t * 1.1) *
    (t > long ? Math.exp(-(t - long) * 14) : 1) *
    (Math.sin(tau * f * t) + 0.35 * Math.sin(tau * 2 * f * t))
};
const tails = { piano: 0.5, box: 1.6, pluck: 0.9, pad: 1.6, bass: 0.3 };
const letters = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const hertz = name => {
  const [, letter, sharp, octave] = /^([A-G])([#b]?)(\d)$/.exec(name);
  return 440 * 2 ** ((letters[letter] + (sharp === '#' ? 1 : sharp === 'b' ? -1 : 0) + 12 * (octave - 4) - 9) / 12);
};
// The same noise on every run.
function noise(seed = 7) {
  let x = seed;
  return () => (x = (x * 48271) % 2147483647) / 1073741823.5 - 1;
}
// Four combs and two all-passes: enough of a room for this.
function room(dry, wet) {
  const out = new Float32Array(dry.length);
  for (const [ms, back] of [
    [29.7, 0.79],
    [37.1, 0.77],
    [41.1, 0.75],
    [43.7, 0.73]
  ]) {
    const line = new Float32Array(Math.round((ms * rate) / 1000));
    let dull = 0;
    for (let i = 0, j = 0; i < dry.length; i++, j = (j + 1) % line.length) {
      const echo = line[j];
      dull += 0.45 * (echo - dull);
      line[j] = dry[i] + dull * back;
      out[i] += echo / 4;
    }
  }
  for (const ms of [5, 1.7]) {
    const line = new Float32Array(Math.round((ms * rate) / 1000));
    for (let i = 0, j = 0; i < out.length; i++, j = (j + 1) % line.length) {
      const old = line[j];
      const next = out[i] + old * 0.7;
      line[j] = next;
      out[i] = old - 0.7 * next;
    }
  }
  return out.map((echo, i) => dry[i] * (1 - wet * 0.4) + echo * wet);
}
// `parts`: instrument, loudness, and notes as [beat, name, beats].
function render({ bpm, beats, parts, wet = 0.3, extra }) {
  const beat = 60 / bpm;
  const length = Math.ceil((beats * beat + 3) * rate);
  const mix = new Float32Array(length);
  for (const { instrument, loud, notes } of parts)
    for (const [at, name, long, strength = 1] of notes) {
      const [f, held] = [hertz(name), long * beat];
      const first = Math.round(at * beat * rate);
      const last = Math.min(length, first + Math.round((held + tails[instrument]) * rate));
      const end = last - first;
      for (let i = 0; i < end; i++) {
        const fade = Math.min(1, (end - i) / 480);
        mix[first + i] += loud * strength * fade * instruments[instrument](f, i / rate, held);
      }
    }
  extra?.(mix, beat);
  const sound = room(mix, wet);
  const peak = sound.reduce((most, x) => Math.max(most, Math.abs(x)), 0);
  const fade = 2.5 * rate;
  return Int16Array.from(sound, (x, i) => (x / peak) * 0.8 * 32767 * Math.min(1, i / 600, (length - i) / fade));
}
// A melody written as “E5:1 G5:2 -:1”, one after another from beat `from` on.
function tune(text, from = 0) {
  let at = from;
  return text
    .trim()
    .split(/\s+/)
    .flatMap(word => {
      const [name, long] = word.split(':');
      const note = [at, name, Number(long)];
      at += Number(long);
      return name === '-' ? [] : [note];
    });
}
// One chord per bar, its notes in the given order, each `step` beats after the last.
const broken = (chords, order, step, long, bar = 4) =>
  chords.flatMap((chord, i) =>
    order.map((k, n) => [i * bar + n * step, chord.split(' ')[k], long, n % (order.length / 2) ? 0.75 : 1])
  );
const held = (chords, bar = 4, long = bar) =>
  chords.flatMap((chord, i) => chord.split(' ').map(name => [i * bar, name, long]));
const twice = list => [...list, ...list];

const songs = {
  morning: () => {
    const chords = twice([
      'C3 G3 E4 G4',
      'B2 G3 D4 G4',
      'A2 E3 C4 E4',
      'F2 C3 A3 C4',
      'C3 G3 E4 G4',
      'A2 E3 C4 E4',
      'F2 C3 A3 C4',
      'G2 D3 B3 D4'
    ]);
    return render({
      bpm: 92,
      beats: 64,
      parts: [
        { instrument: 'piano', loud: 0.42, notes: broken(chords, [0, 1, 2, 3, 2, 3, 2, 1], 0.5, 1.2) },
        {
          instrument: 'piano',
          loud: 0.75,
          notes: tune(`-:16
            E5:1.5 D5:.5 C5:1 G4:1  B4:1.5 C5:.5 D5:2  C5:1.5 B4:.5 A4:1 E4:1  F4:1 A4:1 C5:2
            E5:1 G5:1 E5:1 C5:1  A4:1.5 C5:.5 E5:2  D5:1 C5:1 A4:1 C5:1  D5:3 -:1
            E5:1.5 D5:.5 C5:1 G5:1  G5:1.5 F5:.5 D5:2  E5:1 C5:1 A4:1 B4:1  C5:4`)
        },
        { instrument: 'pad', loud: 0.1, notes: held(chords.map(chord => chord.split(' ').slice(1, 3).join(' '))) }
      ]
    });
  },
  rain: () => {
    const chords = twice(['A2 E3 A3 C4', 'F2 C3 F3 A3', 'C3 G3 C4 E4', 'G2 D3 G3 B3', 'A2 E3 A3 C4', 'E2 B2 E3 G3']);
    return render({
      bpm: 70,
      beats: 48,
      wet: 0.42,
      parts: [
        { instrument: 'piano', loud: 0.45, notes: broken(chords, [0, 1, 2, 3], 1, 2.4) },
        {
          instrument: 'piano',
          loud: 0.7,
          notes: tune(`-:4 -:1 C5:1 A4:2  G4:3 E4:1  D4:2 G4:2  E4:1 A4:1 C5:2  B4:4
            E5:2 D5:1 C5:1  A4:3 C5:1  G4:2 E4:2  D4:1 G4:1 B4:2  C5:1 B4:1 A4:2  G4:1 E4:3`)
        },
        { instrument: 'pad', loud: 0.12, notes: held(chords.map(chord => chord.split(' ').slice(2).join(' '))) }
      ],
      extra(mix) {
        const hiss = noise();
        let [low, lower] = [0, 0];
        for (let i = 0; i < mix.length; i++) {
          const x = hiss();
          low += 0.35 * (x - low);
          lower += 0.03 * (low - lower);
          mix[i] += (low - lower) * 0.055 * (1 + 0.3 * Math.sin((tau * i) / rate / 9));
        }
        // Single drops.
        const drop = noise(99);
        for (let at = 0.3; at < mix.length / rate - 1; at += 0.12 + Math.abs(drop()) * 0.5) {
          const f = 1500 + 1300 * Math.abs(drop());
          const loud = 0.03 * Math.abs(drop());
          for (let i = 0; i < rate * 0.05; i++)
            mix[Math.floor(at * rate) + i] +=
              loud * Math.exp((-i / rate) * 90) * Math.sin(tau * f * (1 + i / rate) * (i / rate));
        }
      }
    });
  },
  stars: () => {
    const chords = twice([
      'D4 F#4 A4 C#5',
      'B3 D4 F#4 A4',
      'G3 B3 D4 F#4',
      'A3 C#4 E4 G4',
      'D4 F#4 A4 C#5',
      'G3 B3 D4 F#4'
    ]);
    const octave = by => chord => chord.replace(/\d/g, n => Number(n) + by);
    return render({
      bpm: 66,
      beats: 48,
      wet: 0.5,
      parts: [
        { instrument: 'box', loud: 0.3, notes: broken(chords.map(octave(1)), [0, 1, 2, 3, 2, 1, 2, 3], 0.5, 0.5) },
        {
          instrument: 'box',
          loud: 0.5,
          notes: tune(`-:8 F#6:2 E6:1 D6:1  C#6:3 A5:1  D6:1 F#6:1 A6:2  G6:1 F#6:1 D6:2
            A5:2 D6:1 F#6:1  E6:1 D6:1 B5:2  G5:1 B5:1 D6:2  C#6:2 E6:2  F#6:2 E6:1 D6:1  D6:4`)
        },
        { instrument: 'pad', loud: 0.17, notes: held(chords) },
        {
          instrument: 'bass',
          loud: 0.22,
          notes: chords.map((chord, i) => [i * 4, octave(-1)(chord).split(' ')[0], 3.5])
        }
      ]
    });
  },
  walk: () => {
    const chords = twice([
      'G3 B3 D4 G4',
      'E3 G3 B3 E4',
      'C3 E3 G3 C4',
      'D3 F#3 A3 D4',
      'G3 B3 D4 G4',
      'C3 E3 G3 C4',
      'D3 F#3 A3 D4',
      'G3 B3 D4 G4'
    ]);
    // Uneven eighths make it stroll.
    const swing = notes => notes.map(([at, ...rest]) => [at % 1 === 0.5 ? at + 0.13 : at, ...rest]);
    return render({
      bpm: 104,
      beats: 64,
      wet: 0.18,
      parts: [
        {
          instrument: 'pluck',
          loud: 0.2,
          notes: chords.flatMap((chord, i) =>
            [1, 3].flatMap(on =>
              chord
                .split(' ')
                .slice(1)
                .map(name => [i * 4 + on, name, 0.4])
            )
          )
        },
        {
          instrument: 'bass',
          loud: 0.55,
          notes: chords.flatMap((chord, i) => {
            const [root, , fifth] = chord.replace(/\d/g, n => n - 1).split(' ');
            return [
              [i * 4, root, 0.9],
              [i * 4 + 2, fifth, 0.9]
            ];
          })
        },
        {
          instrument: 'pluck',
          loud: 0.55,
          notes: swing(
            tune(`-:8
            C5:1 E5:.5 G5:.5 E5:1 C5:1  D5:1.5 E5:.5 F#5:1 A5:1  B5:1 A5:.5 G5:.5 D5:2  E5:.5 G5:.5 E5:1 C5:2  D5:1 F#5:1 A5:.5 F#5:.5 D5:1  G5:3 -:1
            D5:.5 G5:.5 B5:1 A5:1 G5:1  E5:1 G5:1 B4:2  C5:1 E5:.5 G5:.5 E5:1 C5:1  D5:1.5 E5:.5 F#5:2  G5:1 B5:.5 D6:.5 B5:1 G5:1  E5:.5 G5:.5 E5:1 C5:2  A5:1 F#5:1 D5:1 F#5:1  G5:3`)
          )
        }
      ],
      extra(mix, beat) {
        const hiss = noise(31);
        for (let n = 0; n < 128; n++) {
          const at = Math.round((n / 2 + (n % 2 ? 0.13 : 0)) * beat * rate);
          let last = 0;
          for (let i = 0; i < rate * 0.05; i++) {
            const x = hiss();
            mix[at + i] += (x - last) * (n % 2 ? 0.016 : 0.03) * Math.exp((-i / rate) * 70);
            last = x;
          }
        }
      }
    });
  }
};
const demos = [
  { id: 'morning', title: '晨光', names: ['Morning Light', '早晨'] },
  { id: 'rain', title: '小雨', names: ['Light Rain', '下雨'] },
  { id: 'stars', title: '星空', names: ['Starry Sky', '星星'] },
  { id: 'walk', title: '散步', names: ['A Walk'] }
];

function encode(samples) {
  const write = opusWriter('music');
  const packets = [];
  for (let i = 0; i < samples.length; i += frameSamples) {
    const frame = new Int16Array(frameSamples);
    frame.set(samples.subarray(i, i + frameSamples));
    packets.push(write(frame));
  }
  return packets;
}
async function save(entry, packets) {
  const file = writeOgg(packets);
  // What was written must be readable, or the program would not start with it.
  if (readOgg(file).length !== packets.length) throw new Error(`${entry.title} 没有写对`);
  await writeFile(join(demoFolder, entry.file), file);
  console.log(
    `《${entry.title}》 ${Math.round((packets.length * 60) / 1000)} 秒，${Math.round(file.length / 1024)} KB`
  );
}
const read = async () => JSON.parse(await readFile(listFile, 'utf8').catch(() => '[]'));
const write = list => writeFile(listFile, `${JSON.stringify(list, null, 2)}\n`);

async function add(source, title, names) {
  const list = await read();
  if (list.some(song => song.title === title)) throw new Error(`已经有《${title}》了`);
  const folder = await mkdtemp(join(tmpdir(), 'momo-song-'));
  try {
    let wav = source;
    if (extname(source).toLowerCase() !== '.wav') {
      wav = join(folder, 'song.wav');
      await promisify(execFile)('afconvert', ['-f', 'WAVE', '-d', `LEI16@${rate}`, '-c', '1', source, wav]);
    }
    const writer = opusWriter('music');
    const packets = [];
    for await (const frame of frames(wholeFile(await readFile(wav)))) packets.push(writer(frame));
    const free = (n = 1) => (list.some(({ id }) => id === `song-${n}`) ? free(n + 1) : `song-${n}`);
    const id = free();
    const entry = { id, title, names, file: `${id}.ogg` };
    await save(entry, packets);
    await write([...list, entry]);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

const [how, ...rest] = process.argv.slice(2);
if (how === 'demo') {
  const entries = demos.map(demo => ({ ...demo, file: `${demo.id}.ogg` }));
  for (const entry of entries) await save(entry, encode(songs[entry.id]()));
  const own = new Set(entries.map(({ id }) => id));
  await write([...entries, ...(await read()).filter(({ id }) => !own.has(id))]);
} else if (how === 'add' && rest.length >= 2) {
  const [source, title, ...names] = rest;
  await add(source, title, names);
  console.log(`${basename(source)} 加好了，重启服务后就能点`);
} else if (how === 'list') for (const { title, names } of await read()) console.log([title, ...names].join('、'));
else {
  console.error(usage);
  process.exitCode = 1;
}
