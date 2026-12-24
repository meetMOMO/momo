import { hearRate } from './opus.js';

// Decides when someone starts and stops talking (MOMO-US-603). It is the detector the page uses (MOMO-US-304), with the
// same thresholds, so a pause in the middle of a sentence ends no message on any of them. Its model comes inside the
// package, runs here and sends nothing anywhere.
type Brain = {
  memory: { buffer: ArrayBuffer };
  brain_new: () => number;
  brain_process: (self: number, samples: number, length: number) => number;
  brain_reset: (self: number) => void;
  brain_set_thresholds: (
    self: number,
    which: number,
    positive: number,
    negative: number,
    hangoverMs: number,
    minSpeechMs: number
  ) => void;
  brain_take_events: (into: number, self: number) => void;
  __wbindgen_export: (bytes: number, align: number) => number;
  __wbindgen_export2: (address: number, bytes: number, align: number) => void;
  __wbindgen_add_to_stack_pointer: (by: number) => number;
};
// The package only offers its browser half by name. The version and its files are pinned by the lockfile.
const file = new URL('./chunks/brain_wasm_auricle-UM46Pc4l.js', import.meta.resolve('auricle'));
const { BRAIN_WASM_B64 } = (await import(file.href)) as { BRAIN_WASM_B64: string };
// The types of this global only come with the browser's.
const { Module, Instance } = (
  globalThis as unknown as {
    WebAssembly: {
      Module: new (bytes: Uint8Array) => object;
      Instance: new (module: object, imports: object) => { exports: unknown };
    };
  }
).WebAssembly;
const compiled = new Module(Buffer.from(BRAIN_WASM_B64, 'base64'));

const step = 512;
const eventNames = ['', 'candidate', 'confirmed', 'pause', 'end', 'misfire'] as const;
const silenceMs = 864;
const minSpeechMs = 160;
// Heard before anyone knew that it was speech, so that the first syllable is not cut off.
const leadPieces = 16;
export const maxSpeechSamples = 90 * hearRate;

export type Heard =
  { type: 'start' } | { type: 'misfire' } | { type: 'speech'; samples: Float32Array<ArrayBuffer> } | { type: 'long' };

export function speechDetector() {
  const { exports } = new Instance(compiled, {
    './auricle_brain_bg.js': {
      __wbg___wbindgen_throw_41e9ee4f547fc59a: () => {
        throw new Error('speech detector failed');
      }
    }
  });
  const brain = exports as Brain;
  const self = brain.brain_new();
  brain.brain_set_thresholds(self, 0, 0.5, 0.35, silenceMs, minSpeechMs);
  const pending = new Float32Array(step);
  let filled = 0;
  // Everything since the possible start of speech, or just the lead while nobody talks.
  let kept: Float32Array[] = [];
  let length = 0;
  let talking = false;
  let confirmed = false;

  function events() {
    const into = brain.__wbindgen_add_to_stack_pointer(-16);
    try {
      brain.brain_take_events(into, self);
      const view = new DataView(brain.memory.buffer);
      const [address, count] = [view.getInt32(into, true), view.getInt32(into + 4, true)];
      const pairs = new Uint32Array(brain.memory.buffer, address, count).slice();
      brain.__wbindgen_export2(address, count * 4, 4);
      return pairs.filter((_, i) => i % 2 === 0);
    } finally {
      brain.__wbindgen_add_to_stack_pointer(16);
    }
  }
  function forget() {
    for (const piece of kept) piece.fill(0);
    kept = [];
    length = 0;
    talking = confirmed = false;
  }
  function take() {
    const samples = new Float32Array(length);
    let offset = 0;
    for (const piece of kept) {
      samples.set(piece, offset);
      offset += piece.length;
    }
    forget();
    return samples;
  }
  function process(): Heard[] {
    const heard: Heard[] = [];
    kept.push(pending.slice());
    length += step;
    // The detector frees this copy itself.
    const address = brain.__wbindgen_export(step * 4, 4);
    new Float32Array(brain.memory.buffer, address, step).set(pending);
    brain.brain_process(self, address, step);
    for (const code of events()) {
      const name = eventNames[code];
      if (name === 'candidate') talking = true;
      else if (name === 'confirmed') {
        confirmed = true;
        heard.push({ type: 'start' });
      } else if (name === 'misfire') {
        talking = confirmed = false;
        heard.push({ type: 'misfire' });
      } else if (name === 'end' && confirmed) heard.push({ type: 'speech', samples: take() });
    }
    if (length > maxSpeechSamples) {
      // The detector itself goes on, so that it still hears where this ends. Reset, it would take the rest for a new
      // sentence.
      forget();
      heard.push({ type: 'long' });
    }
    if (!talking && kept.length > leadPieces)
      for (const old of kept.splice(0, kept.length - leadPieces)) {
        length -= old.length;
        old.fill(0);
      }
    return heard;
  }
  return {
    push(samples: Int16Array): Heard[] {
      const heard: Heard[] = [];
      for (const sample of samples) {
        pending[filled++] = sample / 32768;
        if (filled < step) continue;
        filled = 0;
        heard.push(...process());
      }
      return heard;
    },
    reset() {
      filled = 0;
      pending.fill(0);
      forget();
      brain.brain_reset(self);
    }
  };
}
