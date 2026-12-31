import { Euler, Quaternion, Vector3, type Bone, type Object3D } from 'three';
import type { Touch } from './hand';

// What the cat does without being told (MOMO-US-608): it blinks and flicks an ear when it feels like it, its ears and
// its tail hang on springs, and it leans into a hand. The motions in the model files repeat every few seconds, and next
// to them this never does. The springs and the timing of the lids follow beasts-by-number (MIT,
// github.com/czczc/beasts-by-number).

// Each joint is pulled to where the motion would have it. `stiff` from the first joint to the last, in radians a second,
// `limit` how far it may stray, `air` how much its own way through the air holds it back. `tip`: where the last one ends.
const hanging = [
  // The folded ear, whose tip is loose, and the upright one.
  { bones: ['ear1L', 'ear2L'], tip: [0.28, -0.12, 0.08], stiff: [26, 16], damp: 0.45, limit: [0.16, 0.3], air: 1.6 },
  { bones: ['ear1R', 'ear2R'], tip: [-0.04, 0.26, -0.08], stiff: [32, 24], damp: 0.45, limit: [0.16, 0.2], air: 2 },
  // Its first joints are inside the body.
  {
    bones: [1, 2, 3, 4, 5, 6, 7, 8].map(i => `tail${i}`),
    tip: [0, 0.1, -0.22],
    stiff: [15, 8],
    damp: 0.55,
    limit: [0.02, 0.16],
    air: 1.2
  }
];

type Joint = {
  bone: Bone;
  tip: Vector3;
  stiff: number;
  damp: number;
  limit: number;
  air: number;
  // Where it points in the world and how fast that changes. Unknown before the first picture.
  way?: Vector3;
  speed: Vector3;
  at: Vector3;
};

type Swing = { off: number; speed: number };

const mix = (a: number, b: number, part: number) => a + (b - a) * part;
const near = (seconds: number, speed: number) => 1 - Math.exp(-seconds * speed);
const clamp = (value: number, most: number) => Math.min(most, Math.max(-most, value));
const turn = (x: number, y: number, z: number) => new Quaternion().setFromEuler(new Euler(x, y, z, 'YXZ'));
// A spring is worked out in steps of this many seconds, or it would burst at thirty pictures a second.
const small = 0.009;

const flickSeconds = 0.24;

export class Life {
  // Everything this moves. Whoever plays the motions has to put these back before the next one.
  readonly bones: Bone[];
  private readonly head: Bone;
  private readonly ears: Bone[];
  private readonly chains: Joint[][];
  // Seconds until the lids are open again after the next blink.
  private lids = 2;
  private flick = { ear: 0, at: flickSeconds };
  private petted = 0;
  private side = 0;
  private clock = 0;
  // The head wobbles when the whole cat is moved: how far and how fast, sideways and up.
  private readonly wobble: [Swing, Swing] = [
    { off: 0, speed: 0 },
    { off: 0, speed: 0 }
  ];

  constructor(
    private readonly scene: Object3D,
    private readonly chance = Math.random
  ) {
    const bone = (name: string) => scene.getObjectByName(name) as Bone;
    this.head = bone('head');
    this.ears = ['ear1L', 'ear2L', 'ear1R'].map(bone);
    this.chains = hanging.map(({ bones, tip, stiff, limit, damp, air }) =>
      bones.map((name, i) => {
        const part = i / (bones.length - 1);
        const next = bones[i + 1];
        return {
          bone: bone(name),
          tip: next ? bone(next).position.clone() : new Vector3(...tip),
          stiff: mix(stiff[0]!, stiff[1]!, part),
          limit: mix(limit[0]!, limit[1]!, part),
          damp,
          air,
          speed: new Vector3(),
          at: new Vector3()
        };
      })
    );
    this.bones = [this.head, ...this.chains.flat().map(({ bone }) => bone)];
  }

  // How far the lids are closed, 0 to 1. Now and then it blinks twice.
  blink(seconds: number) {
    this.lids -= seconds;
    if (this.lids < 0) this.lids = this.chance() < 0.2 ? 0.28 : 2 + this.chance() * 4;
    return this.lids < 0.18 ? 1 - Math.abs(this.lids / 0.09 - 1) : 0;
  }

  // On top of the pose the bones are in. `asleep`: how much of that pose is the sleeping one, 0 to 1.
  move(seconds: number, { petted, side, pull }: Touch, asleep = 0) {
    if (!seconds) return;
    this.clock += seconds;
    this.petted += (petted - this.petted) * near(seconds, petted > this.petted ? 5 : 2.2);
    this.side += (side - this.side) * near(seconds, 5);
    const steps = Math.ceil(seconds / small);
    this.lean(seconds / steps, steps, pull);
    this.listen(seconds);
    this.scene.updateMatrixWorld();
    const [left, right, tail] = this.chains as [Joint[], Joint[], Joint[]];
    this.hang(left, seconds, steps, pull);
    this.hang(right, seconds, steps, pull);
    // Awake it curls up at the side and asleep around the front. Halfway between it would stick out of the picture as
    // straight as a rod, so on the way it bends to the front.
    this.hang(tail, seconds, steps, pull, -0.45 * asleep * (1 - asleep));
  }

  private lean(step: number, steps: number, pull: Touch['pull']) {
    this.wobble.forEach((axis, i) => {
      const push = clamp(i ? pull.y : pull.x, 14) * 1.3;
      for (let k = 0; k < steps; k++) {
        axis.speed += (push - 121 * axis.off - 5.5 * axis.speed) * step;
        axis.off += axis.speed * step;
      }
    });
    const [across, up] = this.wobble;
    const nuzzle = Math.sin(this.clock * 2.6) * 0.045;
    this.head.quaternion.multiply(
      turn(
        // Not far down, because its chin is just above the heart.
        Math.min(0.07, clamp(up.off, 0.16)) - 0.05 * this.petted,
        0,
        clamp(across.off, 0.16) + (nuzzle - this.side * 0.12) * this.petted
      )
    );
  }
  private listen(seconds: number) {
    const { flick } = this;
    flick.at += seconds;
    if (flick.at > flickSeconds * 3 && this.chance() < seconds * 0.3) {
      flick.at = 0;
      flick.ear = this.chance() < 0.5 ? 0 : 1;
    }
    const part = flick.at / flickSeconds;
    const twitch = part < 1 ? 0.32 * Math.sin(part * Math.PI * 3) * (1 - part) : 0;
    const [left, fold, right] = this.ears;
    // The folded ear moves its tip, the upright one turns. Both go back a little under a hand.
    left!.quaternion.multiply(turn(-0.2 * this.petted, 0, 0));
    fold!.quaternion.multiply(turn(flick.ear ? 0 : twitch, 0, 0));
    right!.quaternion.multiply(turn(-0.24 * this.petted, flick.ear ? twitch : 0, 0));
  }

  private hang(chain: Joint[], seconds: number, steps: number, pull: Touch['pull'], bend = 0) {
    const bent = turn(0, bend, 0);
    const step = seconds / steps;
    const held = chain[0]!.bone.parent!.getWorldQuaternion(new Quaternion());
    for (const joint of chain) {
      const { bone, stiff, damp, limit, speed } = joint;
      const at = new Vector3().setFromMatrixPosition(bone.matrixWorld);
      const own = held.clone().multiply(bone.quaternion).premultiply(bent);
      const goal = joint.tip.clone().applyQuaternion(own).normalize();
      const way = (joint.way ??= (joint.at.copy(at), goal.clone()));
      const drag = at
        .clone()
        .sub(joint.at)
        .divideScalar(seconds)
        .add(new Vector3(pull.x, pull.y, 0));
      drag.multiplyScalar(-joint.air).clampLength(0, 30);
      joint.at.copy(at);
      for (let k = 0; k < steps; k++) {
        speed.addScaledVector(goal, stiff * stiff * step).addScaledVector(way, -stiff * stiff * step);
        speed.multiplyScalar(Math.max(0, 1 - 2 * damp * stiff * step)).addScaledVector(drag, step);
        way.addScaledVector(speed, step);
      }
      way.normalize();
      // Only so far, or an ear would go into the head.
      const angle = way.angleTo(goal);
      if (angle > limit) {
        way.lerpVectors(goal, way, limit / angle).normalize();
        speed.multiplyScalar(0.5);
      }
      const now = new Quaternion().setFromUnitVectors(goal, way).multiply(own);
      bone.quaternion.copy(held.invert().multiply(now));
      held.copy(now);
    }
  }
}
