import { readFileSync } from 'node:fs';
import { Bone, type Mesh, type MeshStandardMaterial, SphereGeometry, Texture, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Cat } from '../src/pet/cat.ts';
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
  const head = root.getObjectByName('head')!;
  const home = where();
  step(1 / 30, 0);
  expect(where().distanceTo(home)).toBeLessThan(1e-3);
  for (let i = 0; i < 12; i++) step(1 / 30, 12);
  // To the right, so it trails on the left.
  expect(where().x).toBeLessThan(home.x - 0.1);
  expect(head.rotation.z).toBeGreaterThan(0.05);
  for (let i = 0; i < 90; i++) step(1 / 30, 0);
  expect(where().distanceTo(home)).toBeLessThan(0.01);
  expect(head.rotation.z).toBeCloseTo(0, 2);
  for (let i = 0; i < 100; i++) {
    step(0.1, i % 3 ? 900 : -900);
    expect(where().distanceTo(home)).toBeLessThan(0.45);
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
  // Without the ones that come twice.
  const gaps = shut
    .slice(1)
    .map((at, i) => at - shut[i]!)
    .filter(gap => gap > 1);
  expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(1);
});

test('在头上来回抚过才算摸，慢慢摸也算，路过不算，停手后不久就结束', () => {
  const box = { left: 100, top: 100, width: 200, height: 200 };
  const hand = new Hand();
  const across = (from: number, to: number) => {
    for (let i = 0; i <= 100; i++) hand.moved(from + ((to - from) * i) / 100, 160, box);
  };
  // There is no cat yet to be stroked.
  across(100, 300);
  across(300, 100);
  expect(hand.read(1 / 30, box, true).petted).toBe(0);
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

test('按住转动猫的那段路不算摸', () => {
  const box = { left: 100, top: 100, width: 200, height: 200 };
  const hand = new Hand();
  hand.read(1 / 30, box, true);
  for (let x = 300; x > 240; x -= 2) hand.moved(x, 160, box);
  // Held here, turned, and let go on the other side.
  hand.away();
  for (let x = 160; x < 300; x += 2) hand.moved(x, 160, box);
  expect(hand.read(1 / 30, box, true).petted).toBe(0);
});

// The real cat with its real motions, but without its coat: there is nothing here to read a picture with.
async function realCat() {
  const file = readFileSync(new URL('../src/pet/cat-lite.glb', import.meta.url));
  const end = 20 + file.readUInt32LE(12);
  const model = JSON.parse(file.toString('utf8', 20, end));
  for (const part of ['images', 'textures', 'samplers']) delete model[part];
  for (const { pbrMetallicRoughness: coat } of model.materials) delete coat?.baseColorTexture;
  const text = JSON.stringify(model);
  const head = Buffer.from(text + ' '.repeat((4 - (Buffer.byteLength(text) % 4)) % 4));
  const sizes = Buffer.from(file.subarray(0, 20));
  sizes.writeUInt32LE(20 + head.length + file.length - end, 8);
  sizes.writeUInt32LE(head.length, 12);
  const whole = new Uint8Array(Buffer.concat([sizes, head, file.subarray(end)]));
  const parsed = await new GLTFLoader().parseAsync(whole.buffer, '');
  parsed.scene.traverse(part => {
    if ((part as Mesh).isMesh) ((part as Mesh).material as MeshStandardMaterial).map = new Texture();
  });
  return Reflect.construct(Cat, [parsed]) as Cat;
}

test('动作换到一半又换，每根骨骼都从当时的姿势接着走，不突跳', { timeout: 60_000 }, async () => {
  const cat = await realCat();
  const bones: Bone[] = [];
  cat.scene.traverse(part => void ((part as Bone).isBone && bones.push(part as Bone)));
  let before = bones.map(({ quaternion }) => quaternion.clone());
  // The most that a bone turns from one picture to the next, in degrees.
  const run = (pictures: number) => {
    let most = 0;
    for (let i = 0; i < pictures; i++) {
      cat.update(1 / 30, faces.plain);
      bones.forEach(({ quaternion }, k) => (most = Math.max(most, quaternion.angleTo(before[k]!) * (180 / Math.PI))));
      before = bones.map(({ quaternion }) => quaternion.clone());
    }
    return most;
  };
  const motions = ['hold', 'hello', 'think', 'cheer', 'snooze'] as const;
  const jumps: string[] = [];
  for (const first of motions)
    for (const second of motions)
      for (const third of motions) {
        if (first === second || second === third) continue;
        cat.play(first);
        run(45);
        cat.play(second);
        const most = [run(5)];
        cat.play(third);
        most.push(run(12));
        if (Math.max(...most) > 35) jumps.push(`${first} ${second} ${third}: ${Math.max(...most).toFixed()}`);
      }
  expect(jumps).toEqual([]);
});

test('爪子松开后爱心就收起来，要求减少动态效果时新姿势一次到位', async () => {
  const cat = await realCat();
  const heart = cat.scene.getObjectByName('heart')!;
  const hips = cat.scene.getObjectByName('hips')!;
  const run = (pictures: number) => {
    for (let i = 0; i < pictures; i++) cat.update(1 / 30, faces.plain);
  };
  cat.play('hold');
  run(1);
  // The first one is there at once.
  expect(heart.scale.x).toBeGreaterThan(0.9);
  cat.play('cheer');
  run(6);
  expect(heart.scale.x).toBeLessThan(0.05);
  cat.play('hold');
  run(30);
  expect(heart.scale.x).toBeGreaterThan(0.9);
  // It takes its time to lie down.
  const up = hips.position.z;
  cat.play('snooze');
  run(6);
  const partly = hips.position.z;
  run(60);
  const down = hips.position.z;
  expect((partly - up) / (down - up)).toBeLessThan(0.5);
  cat.play('hold');
  cat.update(1 / 30, faces.plain, undefined, undefined, false);
  expect(hips.position.z).toBeCloseTo(up);
  expect(heart.scale.x).toBeGreaterThan(0.9);
});
