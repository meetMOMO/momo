// How Momo looks while it does something (MOMO-US-608). Plain data and small rules without three.js, shared by the pet on
// the page and by the pictures for a round display (MOMO-US-626), so that both make the same faces.
export type Doing = 'idle' | 'listen' | 'think' | 'speak';
export type PetTone = 'warm' | 'bright' | 'gentle';
export type PetState = { doing: Doing; tone?: PetTone };

// The motions inside the model files, see scripts/pet-models.mjs. They all sit, so nothing walks out of the picture.
export type Motion = 'hold' | 'hello' | 'think' | 'cheer' | 'snooze';
export const helloSeconds = 2.4;
const cheerSeconds = 2.4;
const asleepAfter = 300;
const toneLasts = 8;

// Shapes of the model by name, 0 to 1. Those of the eyes stand for both eyes.
export const eyeShapes = ['blink', 'wide', 'happy'] as const;
export type Shape = (typeof eyeShapes)[number] | 'smile' | 'limp' | 'm_laugh';
export type Face = Partial<Record<Shape, number>>;

export const faces = {
  // Unimpressed, as it is known. Only while nothing is going on.
  plain: {},
  listen: { wide: 1 },
  warm: { smile: 1 },
  bright: { happy: 1, smile: 1 },
  // Soft eyes. Never a frown or tears next to somebody who is sad.
  gentle: { limp: 0.75, smile: 0.6 },
  asleep: { blink: 1 }
} satisfies Record<string, Face>;

// `since`: seconds since `state` last changed. `petted`: somebody strokes its head.
export function lookOf(
  { doing, tone = 'warm' }: PetState,
  since: number,
  petted = false
): { motion: Motion; face: Face } {
  if (doing === 'listen') return { motion: 'hold', face: faces.listen };
  if (doing === 'think') return { motion: 'think', face: faces.warm };
  if (doing === 'speak') {
    if (tone === 'bright' && since < cheerSeconds) return { motion: 'cheer', face: faces.plain };
    return { motion: 'hold', face: faces[tone] };
  }
  // It enjoys that, but next to a sad message it does not beam.
  if (petted) return { motion: 'hold', face: tone === 'gentle' ? faces.gentle : faces.bright };
  if (since >= asleepAfter) return { motion: 'snooze', face: faces.plain };
  // Next to a sad message or a call for help it never goes back to looking unimpressed.
  return { motion: 'hold', face: since < toneLasts || tone === 'gentle' ? faces[tone] : faces.plain };
}

// How long the mouth moves for a reply that is only shown, not read aloud.
export const silentSeconds = (reply: string) => Math.min(5, Math.max(1.2, Array.from(reply).length / 7));
