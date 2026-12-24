import { frameSamples, speakRate } from './opus.js';

// Turns the WAV file or stream of a speech service into 60 ms frames of 24 kHz mono samples (MOMO-US-603).

const half = 12;
// A windowed sinc filter, so that a 32 or 48 kHz voice does not whistle after it was brought down to 24 kHz.
function resampler(rate: number) {
  if (rate === speakRate) return (samples: Float32Array) => samples;
  const step = rate / speakRate;
  const cut = Math.min(1, 1 / step);
  const reach = Math.ceil(half / cut);
  let kept = new Float32Array(reach);
  // Where the next output sample lies, counted from the start of `kept`.
  let at = reach;
  return (samples: Float32Array, last = false) => {
    const all = new Float32Array(kept.length + samples.length + (last ? reach : 0));
    all.set(kept);
    all.set(samples, kept.length);
    const out = new Float32Array(Math.max(0, Math.ceil((all.length - reach - at) / step)));
    let made = 0;
    for (; at + reach < all.length && made < out.length; at += step) {
      const middle = Math.floor(at);
      let sum = 0;
      for (let i = middle - reach + 1; i <= middle + reach; i++) {
        const x = (i - at) * cut;
        const window = 0.5 + 0.5 * Math.cos((Math.PI * (i - at)) / reach);
        sum += (all[i] ?? 0) * (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x)) * window * cut;
      }
      out[made++] = sum;
    }
    const drop = Math.max(0, Math.floor(at) - reach);
    kept = all.slice(drop);
    at -= drop;
    return out.subarray(0, made);
  };
}

type Format = { rate: number; channels: number };
class Unplayable extends Error {}

// Reads the header piece by piece. Services write extra chunks, and a stream does not know its own length.
function wavReader() {
  let buffer = Buffer.alloc(0);
  let format: Format | undefined;
  let left: number | undefined;
  return (part: Uint8Array): { format: Format; samples: Float32Array } | undefined => {
    buffer = Buffer.concat([buffer, part]);
    if (left === undefined) {
      if (buffer.length < 12) return;
      if (buffer.toString('latin1', 0, 4) !== 'RIFF' || buffer.toString('latin1', 8, 12) !== 'WAVE')
        throw new Unplayable('not a WAV file');
      let offset = 12;
      while (left === undefined) {
        if (buffer.length < offset + 8) return;
        const name = buffer.toString('latin1', offset, offset + 4);
        const size = buffer.readUInt32LE(offset + 4);
        if (name === 'data') {
          // Zero or the largest number means that the writer did not know yet.
          left = size === 0 || size >= 0x7fffff00 ? Infinity : size;
          buffer = buffer.subarray(offset + 8);
        } else {
          if (size > 1024 * 1024) throw new Unplayable('header too large');
          if (buffer.length < offset + 8 + size) return;
          if (name === 'fmt ') {
            const [kind, bits] = [buffer.readUInt16LE(offset + 8), buffer.readUInt16LE(offset + 22)];
            const channels = buffer.readUInt16LE(offset + 10);
            const rate = buffer.readUInt32LE(offset + 12);
            if ((kind !== 1 && kind !== 0xfffe) || bits !== 16 || channels < 1 || channels > 2)
              throw new Unplayable('unknown sample format');
            if (rate < 8000 || rate > 96_000) throw new Unplayable('unknown sample rate');
            format = { rate, channels };
          }
          offset += 8 + size + (size % 2);
        }
      }
    }
    if (!format) throw new Unplayable('no format');
    const width = format.channels * 2;
    const usable = Math.min(buffer.length, left);
    const count = Math.floor(usable / width);
    const samples = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      let sum = 0;
      for (let c = 0; c < format.channels; c++) sum += buffer.readInt16LE(i * width + c * 2);
      samples[i] = sum / format.channels;
    }
    left -= count * width;
    buffer = buffer.subarray(count * width);
    return { format, samples };
  };
}

export async function* frames(body: AsyncIterable<Uint8Array>): AsyncGenerator<Int16Array> {
  const read = wavReader();
  let resample: ReturnType<typeof resampler> | undefined;
  let frame = new Int16Array(frameSamples);
  let filled = 0;
  const full: Int16Array[] = [];
  const put = (samples: Float32Array) => {
    for (const sample of samples) {
      frame[filled++] = Math.max(-32768, Math.min(32767, Math.round(sample)));
      if (filled < frameSamples) continue;
      full.push(frame);
      frame = new Int16Array(frameSamples);
      filled = 0;
    }
  };
  for await (const part of body) {
    const next = read(part);
    if (!next) continue;
    resample ??= resampler(next.format.rate);
    put(resample(next.samples));
    yield* full.splice(0);
  }
  if (!resample) throw new Unplayable('no sound');
  put(resample(new Float32Array(0), true));
  // The rest of the last frame stays silent.
  if (filled) full.push(frame);
  yield* full;
}
// Reads on while the listener is still at the beginning. A service only waits so long for its sound to be fetched, and
// a call plays it no faster than it is spoken.
export async function* ahead<T>(source: AsyncIterable<T>): AsyncGenerator<T> {
  const ready: T[] = [];
  const now: { state: 'reading' | 'done' | 'failed' | 'dropped'; failure?: unknown } = { state: 'reading' };
  let more = Promise.withResolvers<void>();
  void (async () => {
    try {
      for await (const item of source) {
        if (now.state === 'dropped') return;
        ready.push(item);
        more.resolve();
      }
      now.state = 'done';
    } catch (error) {
      now.failure = error;
      now.state = 'failed';
    }
    more.resolve();
  })();
  try {
    for (;;) {
      while (ready.length) yield ready.shift()!;
      if (now.state === 'failed') throw now.failure;
      if (now.state === 'done') return;
      await more.promise;
      more = Promise.withResolvers();
    }
  } finally {
    now.state = 'dropped';
    ready.length = 0;
  }
}
export const wholeFile = async function* (audio: Uint8Array) {
  yield audio;
};
