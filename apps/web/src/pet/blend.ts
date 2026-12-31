import type { Motion } from './moods';

// How the cat gets from one motion to the next (MOMO-US-608).

export const ease = (part: number) => {
  const x = Math.min(1, Math.max(0, part));
  return x * x * (3 - 2 * x);
};
// In seconds. It lies down slowly and gets up a little faster.
const changeSeconds = (from: Motion, to: Motion) => (to === 'snooze' ? 1.3 : from === 'snooze' ? 0.8 : 0.42);

export class Blend {
  motion?: Motion;
  // How much of each motion is in the pose, together 1.
  readonly shares = new Map<Motion, number>();
  private from = new Map<Motion, number>();
  private part = 1;
  private seconds = 0;

  // A change starts from what is there, also in the middle of another one, or the cat would jump.
  to(motion: Motion) {
    this.from = new Map(this.shares);
    this.part = 0;
    this.seconds = this.motion ? changeSeconds(this.motion, motion) : 0;
    this.motion = motion;
  }
  step(seconds: number) {
    const { from, motion } = this;
    if (!motion) return this.shares;
    this.part = this.seconds ? Math.min(1, this.part + seconds / this.seconds) : 1;
    const come = ease(this.part);
    for (const name of new Set([...from.keys(), motion]))
      this.shares.set(name, (from.get(name) ?? 0) * (1 - come) + (name === motion ? come : 0));
    return this.shares;
  }
}
