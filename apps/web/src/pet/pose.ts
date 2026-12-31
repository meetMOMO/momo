import { type Bone, type Mesh, type Object3D, Quaternion, Vector3 } from 'three';
import type { Motion } from './moods';

// How the cat gets from one motion to the next (MOMO-US-608). Only the new motion is played. How far the cat was from it
// at that moment, and how fast it was moving, dies away like a spring, so it never jumps, also when the next change comes
// in the middle of this one. Several motions by weight do not work: three.js mixes their rotations two at a time, each the
// shorter way round, and that way may change in between. Then an arm flips over within one picture.

// In seconds. It lies down slowly and gets up a little faster. `asleep`: how far down it is, 0 to 1.
const changeSeconds = (to: Motion, asleep: number) => (to === 'snooze' ? 1.3 : 0.5 + 0.4 * asleep);
// After that time so little is left that nobody sees it.
const spring = 5.5;

type Numbers = Record<string | number, number>;
// `own`: as the motion has it. `shown`: as the cat has it, and `speed` how fast that changes. `off`: what is between the
// two, and `push` how fast that changes.
type Value = {
  on: Numbers;
  key: string | number;
  share: boolean;
  own: number;
  shown: number;
  speed: number;
  off: number;
  push: number;
};
type Turn = { on: Quaternion; own: Quaternion; shown: Quaternion; speed: Vector3; off: Vector3; push: Vector3 };

// A turn as an axis, as long as the angle, the shorter way round. And back.
function arc(to: Quaternion, from: Quaternion) {
  const turn = from.clone().invert().premultiply(to);
  if (turn.w < 0) turn.set(-turn.x, -turn.y, -turn.z, -turn.w);
  const axis = new Vector3(turn.x, turn.y, turn.z);
  const sine = axis.length();
  return axis.multiplyScalar(sine > 1e-9 ? (2 * Math.atan2(sine, turn.w)) / sine : 2);
}
function turned(arc: Vector3) {
  const angle = arc.length();
  return new Quaternion().setFromAxisAngle(angle ? arc.clone().divideScalar(angle) : arc, angle);
}

export class Pose {
  // How much of the pose is holding the heart, and how much is sleeping, 0 to 1.
  readonly parts = { hold: 0, snooze: 0 };
  private readonly values: Value[] = [];
  private readonly turns: Turn[] = [];
  private motion?: Motion;
  private stiff = Infinity;
  private fresh = false;

  constructor(scene: Object3D) {
    const value = (on: unknown, key: string | number, share = false) => {
      const own = (on as Numbers)[key]!;
      this.values.push({ on: on as Numbers, key, share, own, shown: own, speed: 0, off: 0, push: 0 });
    };
    scene.traverse(part => {
      (part as Mesh).morphTargetInfluences?.forEach((_, key) => value((part as Mesh).morphTargetInfluences, key, true));
      if (!(part as Bone).isBone) return;
      for (const on of [part.position, part.scale]) for (const key of ['x', 'y', 'z']) value(on, key);
      const { quaternion: on } = part;
      const [speed, off, push] = [new Vector3(), new Vector3(), new Vector3()];
      this.turns.push({ on, own: on.clone(), shown: on.clone(), speed, off, push });
    });
    for (const key of ['hold', 'snooze']) value(this.parts, key, true);
  }

  // False if it does that already. The first motion is there at once.
  to(motion: Motion) {
    if (motion === this.motion) return false;
    this.stiff = this.motion ? spring / changeSeconds(motion, this.parts.snooze) : Infinity;
    this.motion = motion;
    return (this.fresh = true);
  }
  // Before the motion is worked out. The mixer writes only what changed since its last step, so everything has to be as it
  // left it.
  back() {
    for (const { on, key, own } of this.values) on[key] = own;
    for (const { on, own } of this.turns) on.copy(own);
    for (const name of ['hold', 'snooze'] as const) this.parts[name] = this.motion === name ? 1 : 0;
  }
  // And after that. `moving` is false for somebody who asked for less motion: then the new pose is there at once.
  settle(seconds: number, moving = true) {
    const { fresh } = this;
    const stiff = moving ? this.stiff : Infinity;
    const once = stiff === Infinity;
    const left = Math.exp(-stiff * seconds);
    this.fresh = false;
    for (const value of this.values) {
      const { on, key } = value;
      value.own = on[key]!;
      if (once) value.off = value.push = 0;
      else {
        if (fresh) [value.off, value.push] = [value.shown - value.own, value.speed];
        const pull = value.push + stiff * value.off;
        value.off = (value.off + pull * seconds) * left;
        value.push = (value.push - stiff * pull * seconds) * left;
      }
      let now = value.own + value.off;
      if (value.share) now = Math.min(1, Math.max(0, now));
      if (seconds) value.speed = once ? 0 : (now - value.shown) / seconds;
      on[key] = value.shown = now;
    }
    for (const turn of this.turns) {
      const { on, own, shown, speed, off, push } = turn;
      own.copy(on);
      if (once) {
        off.set(0, 0, 0);
        push.set(0, 0, 0);
      } else {
        if (fresh) {
          off.copy(arc(shown, own));
          push.copy(speed);
        }
        const pull = push.clone().addScaledVector(off, stiff);
        off.addScaledVector(pull, seconds).multiplyScalar(left);
        push.addScaledVector(pull, -stiff * seconds).multiplyScalar(left);
      }
      on.premultiply(turned(off));
      if (seconds) speed.copy(once ? off : arc(on, shown).divideScalar(seconds));
      shown.copy(on);
    }
  }
}
