// Opus frames in and out (MOMO-US-603). What arrives comes from a device anyone can build, so the WebAssembly build is
// used: a broken frame can only harm its own sandbox. The package reads this setting once, when it is loaded.
process.env.OPUS_FORCE_WASM = '1';
const { Decoder, Encoder } = await import('@evan/opus');

export const hearRate = 16_000;
export const speakRate = 24_000;
export const frameMs = 60;
export const frameSamples = (speakRate * frameMs) / 1000;
// Opus never needs more for one packet, and a packet holds 120 ms at most.
export const maxPacket = 1275 * 3 + 7;

// Every stream needs its own decoder. It returns 16 kHz mono samples, or nothing for a packet that is not Opus.
export function opusReader() {
  const decoder = new Decoder({ channels: 1, sample_rate: hearRate });
  return (packet: Uint8Array): Int16Array | undefined => {
    if (!packet.byteLength || packet.byteLength > maxPacket) return;
    try {
      const bytes = decoder.decode(packet).slice();
      return new Int16Array(bytes.buffer, 0, bytes.byteLength >> 1);
    } catch {
      return;
    }
  };
}
// One whole 60 ms frame of 24 kHz mono samples at a time.
export function opusWriter() {
  const encoder = new Encoder({ channels: 1, sample_rate: speakRate, application: 'voip' });
  encoder.bitrate = 32_000;
  encoder.complexity = 5;
  encoder.signal = 'voice';
  return (samples: Int16Array): Uint8Array => encoder.encode(samples).slice();
}
