import { Bone, SphereGeometry, Vector3 } from 'three';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Blend } from '../src/pet/blend.ts';
import { Hand } from '../src/pet/hand.ts';
import { Life } from '../src/pet/life.ts';
import { faces, lookOf } from '../src/pet/moods.ts';
import { roundOff } from '../src/pet/round-off.ts';

// MOMO-US-608: how the cat gets its round outline and what it does without being told.
beforeEach(() => void vi.stubGlobal('window', { screenX: 0, screenY: 0 }));
afterEach(() => vi.unstubAllGlobals());

test('粗的模型在加载时变圆，接缝两边仍然对得上', () => {
  // With a seam from pole to pole, where the same places are there twice.
  const coarse = new SphereGeometry(1, 10, 8);
  const fine = roundOff(coarse);
  expect(fine.index!.count).toBe(coarse.index!.count * 4);
  // How far the middle of the worst triangle is from the ball.
  const flat = ({ index, attributes }: typeof fine) => {
    let worst = 0;
    for (let i = 0; i < index!.count; i += 3) {
      const middle = new Vector3();
      for (let k = 0; k < 3; k++)
        middle.add(new Vector3().fromBufferAttribute(attributes.position!, index!.getX(i + k)));
      worst = Math.max(worst, 1 - middle.divideScalar(3).length());
    }
    return worst;
  };
  expect(flat(fine)).toBeLessThan(flat(coarse) / 3);
  // On the seam (z = 0, x < 0) every place is there twice, so none is alone.
  const seam = new Map<string, number>();
  const { position } = fine.attributes;
  for (let i = 0; i < position!.count; i++) {
    const [x, y, z] = [position!.getX(i), position!.getY(i), position!.getZ(i)];
    if (Math.abs(z) > 1e-6 || x > -0.1) continue;
    const place = `${x.toFixed(5)} ${y.toFixed(5)}`;
    seam.set(place, (seam.get(place) ?? 0) + 1);
  }
  expect(seam.size).toBeGreaterThan(10);
  expect([...seam.values()].every(times => times === 2)).toBe(true);
});

// The bones that move by themselves, each a little above or behind the last.
function skeleton() {
  const root = new Bone();
  const chain = (names: string[], from: Bone, step: [number, number, number]) => {
    for (const name of names) {
      const bone = new Bone();
      bone.name = name;
      bone.position.set(...step);
      from.add(bone);
      from = bone;
    }
    return from;
  };
  const head = chain(['head'], root, [0, 1, 0]);
  chain(['ear1L', 'ear2L'], head, [0, 0.3, 0]);
  chain(['ear1R', 'ear2R'], head, [0, 0.3, 0]);
  const tail = Array.from({ length: 8 }, (_, i) => `tail${i + 1}`);
  const tip = chain(tail, root, [0, 0.1, -0.22]);
  return { root, tip };
}
// Never blinks twice, never flicks an ear.
const calm = () => 1;

test('被搬动时尾巴和头落在后面，停下来会晃回原位，卡顿时也不会乱飞', () => {
  const { root, tip } = skeleton();
  const life = new Life(root, calm);
  const rest = life.bones.map(({ quaternion }) => quaternion.clone());
  const where = () => (root.updateMatrixWorld(true), new Vector3().setFromMatrixPosition(tip.matrixWorld));
  const step = (seconds: number, x: number) => {
    // What the motions do before each picture.
    life.bones.forEach(({ quaternion }, i) => quaternion.copy(rest[i]!));
    life.move(seconds, { petted: 0, side: 0, pull: { x, y: 0 } });
  };
  const home = where();
  step(1 / 30, 0);
  expect(where().distanceTo(home)).toBeLessThan(1e-3);
  for (let i = 0; i < 12; i++) step(1 / 30, 12);
  // To the right, so it trails on the left.
  expect(where().x).toBeLessThan(home.x - 0.1);
  for (let i = 0; i < 90; i++) step(1 / 30, 0);
  expect(where().distanceTo(home)).toBeLessThan(0.01);
  for (let i = 0; i < 100; i++) {
    step(0.1, i % 3 ? 900 : -900);
    expect(where().distanceTo(home)).toBeLessThan(2);
  }
});

test('眨眼没有固定的间隔', () => {
  const life = new Life(skeleton().root);
  const shut: number[] = [];
  let closed = false;
  for (let i = 0; i < 30 * 120; i++) {
    const lids = life.blink(1 / 30);
    expect(lids).toBeGreaterThanOrEqual(0);
    expect(lids).toBeLessThanOrEqual(1);
    if (lids > 0.5 && !closed) shut.push(i / 30);
    closed = lids > 0.5;
  }
  expect(shut.length).toBeGreaterThan(15);
  const gaps = shut.slice(1).map((at, i) => at - shut[i]!);
  expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(1);
});

test('在头上来回抚过才算摸，慢慢摸也算，路过不算，停手后不久就结束', () => {
  const box = { left: 100, top: 100, width: 200, height: 200 };
  const hand = new Hand();
  const across = (from: number, to: number) => {
    for (let i = 0; i <= 10; i++) hand.moved(from + ((to - from) * i) / 10, 160, box);
  };
  across(100, 300);
  expect(hand.read(1 / 30, box, true).petted).toBe(0);
  across(300, 100);
  expect(hand.read(1 / 30, box, true).petted).toBe(1);
  // While it listens, thinks or speaks it does not even lean towards the hand.
  expect(hand.read(1 / 30, box, false).petted).toBe(0);
  for (let i = 0; i < 75; i++) hand.read(1 / 30, box, true);
  expect(hand.read(1 / 30, box, true).petted).toBe(0);
  // Less than one width of the head a second.
  for (let i = 0; i < 120; i++) {
    hand.moved(200 + 40 * Math.sin(i / 9), 160, box);
    hand.read(1 / 30, box, true);
  }
  expect(hand.read(1 / 30, box, true).petted).toBe(1);
});

test('拖着走有速度，一下子换了地方不算', () => {
  const box = { left: 100, top: 100, width: 200, height: 200 };
  const hand = new Hand();
  expect(hand.read(1 / 30, box, true).pull.x).toBeCloseTo(0);
  const { pull } = hand.read(1 / 30, { ...box, left: 120, top: 90 }, true);
  expect(pull.x).toBeGreaterThan(5);
  // Up on the screen is up for the cat.
  expect(pull.y).toBeGreaterThan(2);
  expect(hand.read(1 / 30, { ...box, left: 900 }, true).pull.x).toBeCloseTo(0);
});

test('被摸时眯起眼睛，难过的时候不笑开，忙着的时候不分心', () => {
  expect(lookOf({ doing: 'idle' }, 60, true)).toEqual({ motion: 'hold', face: faces.bright });
  expect(lookOf({ doing: 'idle' }, 400, true).motion).toBe('hold');
  expect(lookOf({ doing: 'idle', tone: 'gentle' }, 60, true).face).toBe(faces.gentle);
  for (const doing of ['listen', 'think', 'speak'] as const)
    expect(lookOf({ doing }, 5, true)).toEqual(lookOf({ doing }, 5));
});

test('动作换到一半又换，从当时的姿势接着走，不突跳', () => {
  const blend = new Blend();
  blend.to('hold');
  // The first one is there at once.
  expect(blend.step(0).get('hold')).toBe(1);
  let before = new Map(blend.shares);
  let most = 0;
  const run = (pictures: number) => {
    for (let i = 0; i < pictures; i++) {
      blend.step(1 / 30);
      for (const [name, share] of blend.shares) most = Math.max(most, Math.abs(share - (before.get(name) ?? 0)));
      expect([...blend.shares.values()].reduce((sum, share) => sum + share)).toBeCloseTo(1);
      before = new Map(blend.shares);
    }
  };
  for (const [motion, pictures] of [
    ['think', 5],
    ['hold', 4],
    ['snooze', 9],
    ['hold', 3],
    ['cheer', 30]
  ] as const) {
    blend.to(motion);
    run(pictures);
  }
  expect(most).toBeLessThan(0.15);
  expect(blend.shares.get('cheer')).toBe(1);
  // It takes its time to lie down.
  blend.to('snooze');
  run(20);
  expect(blend.shares.get('snooze')).toBeLessThan(0.7);
  // For less motion the new pose is there at once.
  expect(blend.step(Infinity).get('snooze')).toBe(1);
});
