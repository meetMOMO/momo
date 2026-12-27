import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { eyeShapes, faces, lookOf, silentSeconds, type Doing, type PetTone } from '../src/pet/moods.ts';
import { talk } from '../src/pet/mouth.ts';

// MOMO-US-608: what the pet does and how it looks. The picture itself is checked in server-e2e/pet.spec.ts.
const doings: Doing[] = ['idle', 'listen', 'think', 'speak'];
const tones: (PetTone | undefined)[] = [undefined, 'warm', 'bright', 'gentle'];
// What a glTF file says about itself, without its data.
function contents(name: string) {
  const file = readFileSync(new URL(`../src/pet/${name}`, import.meta.url));
  return JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12)));
}

test('两个模型都有用到的每个动作和每种脸形，也没有别的动作', () => {
  const motions = new Set(['hello']);
  const shapes = new Set(['aa', 'oh', 'ee', 'ou'].map(shape => `v_${shape}`));
  for (const doing of doings)
    for (const tone of tones)
      for (const since of [0, 5, 20, 400]) {
        const { motion, face } = lookOf({ doing, tone }, since);
        motions.add(motion);
        for (const shape of Object.keys(face))
          for (const side of (eyeShapes as readonly string[]).includes(shape) ? ['_L', '_R'] : [''])
            shapes.add(shape + side);
      }
  for (const name of ['cat-lite.glb', 'cat-mid.glb']) {
    const { animations, meshes, nodes } = contents(name);
    expect(animations.map((clip: any) => clip.name).sort(), name).toEqual([...motions].sort());
    const face = meshes.find((mesh: any) => mesh.name === 'face').extras.targetNames;
    expect(face, name).toEqual(expect.arrayContaining([...shapes]));
    const bones = nodes.map((node: any) => node.name);
    expect(bones, name).toEqual(expect.arrayContaining(['head', 'jaw', 'eye.L', 'eye.R', 'heart']));
  }
});

test('难过的时候不欢呼，也不板着脸；高兴时欢呼一下就停', () => {
  for (const doing of doings)
    for (const since of [0, 5]) expect(lookOf({ doing, tone: 'gentle' }, since).motion).not.toBe('cheer');
  expect(lookOf({ doing: 'speak', tone: 'gentle' }, 0).face).toBe(faces.gentle);
  expect(lookOf({ doing: 'speak', tone: 'bright' }, 0).motion).toBe('cheer');
  expect(lookOf({ doing: 'speak', tone: 'bright' }, 3)).toEqual({ motion: 'hold', face: faces.bright });
});

test('回复的语气过一会儿从脸上消失，五分钟没有动静就睡着', () => {
  expect(lookOf({ doing: 'idle', tone: 'bright' }, 2).face).toBe(faces.bright);
  expect(lookOf({ doing: 'idle', tone: 'bright' }, 60)).toEqual({ motion: 'hold', face: faces.plain });
  // Never unimpressed below a sad message, nor while it thinks about one.
  expect(lookOf({ doing: 'idle', tone: 'gentle' }, 60)).toEqual({ motion: 'hold', face: faces.gentle });
  expect(lookOf({ doing: 'think' }, 60).face).toBe(faces.warm);
  expect(lookOf({ doing: 'idle' }, 299).motion).toBe('hold');
  expect(lookOf({ doing: 'idle' }, 300).motion).toBe('snooze');
  // Only when nothing goes on. A long call never puts it to sleep.
  for (const doing of ['listen', 'think', 'speak'] as const) expect(lookOf({ doing }, 4000).motion).not.toBe('snooze');
});

test('不念出来的回复，嘴动的时间跟着字数走，有上下限', () => {
  expect(silentSeconds('嗯。')).toBe(1.2);
  expect(silentSeconds('字'.repeat(21))).toBeCloseTo(3);
  expect(silentSeconds('字'.repeat(2000))).toBe(5);
});

test('没有声音可听时嘴也会一张一合，中间换气', () => {
  const mouth = talk();
  const open = Array.from({ length: 90 }, () => mouth.read(1 / 30)?.open ?? 0);
  expect(Math.max(...open)).toBeGreaterThan(0.6);
  expect(Math.max(...open)).toBeLessThanOrEqual(1);
  expect(open.filter(value => value === 0).length).toBeGreaterThan(3);
  mouth.stop();
});
