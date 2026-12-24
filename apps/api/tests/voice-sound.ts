// Speech-like sound without any person in it (MOMO-US-603): a buzzing source through three resonances, a syllable every
// 180 ms. The detector takes it for speech, and it needs no file and no licence.
const vowels = [
  [730, 1090, 2440],
  [270, 2290, 3010],
  [300, 870, 2240],
  [530, 1840, 2480]
];
export function babble(ms: number, rate = 16_000) {
  const out = new Int16Array(Math.round((ms * rate) / 1000));
  const state = [0, 1, 2].map(() => [0, 0]);
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const at = i / rate;
    const syllable = at / 0.18;
    const vowel = vowels[Math.floor(syllable) % vowels.length];
    const pitch = 125 + 20 * Math.sin(2 * Math.PI * 1.3 * at) + 6 * Math.sin(2 * Math.PI * 5 * at);
    phase += pitch / rate;
    let x = 0;
    if (phase >= 1) {
      phase -= 1;
      x = 1;
    }
    let sum = 0;
    vowel.forEach((frequency, k) => {
      const width = [80, 100, 140][k];
      const r = Math.exp((-Math.PI * width) / rate);
      const y = x + 2 * r * Math.cos((2 * Math.PI * frequency) / rate) * state[k][0] - r * r * state[k][1];
      state[k][1] = state[k][0];
      state[k][0] = y;
      sum += y * [1, 0.6, 0.3][k];
    });
    const loud = Math.sin(Math.PI * (syllable % 1)) ** 0.5;
    out[i] = Math.max(-32768, Math.min(32767, sum * loud * 2500));
  }
  return out;
}
export const silence = (ms: number, rate = 16_000) => new Int16Array(Math.round((ms * rate) / 1000));
export function join(...parts: Int16Array[]) {
  const all = new Int16Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    all.set(part, offset);
    offset += part.length;
  }
  return all;
}
export function wavFile(samples: Int16Array, rate = 24_000) {
  const head = Buffer.alloc(44);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(36 + samples.length * 2, 4);
  head.write('WAVEfmt ', 8, 'latin1');
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36, 'latin1');
  head.writeUInt32LE(samples.length * 2, 40);
  return Buffer.concat([head, Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength)]);
}
