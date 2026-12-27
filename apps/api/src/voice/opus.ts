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
export function opusWriter(kind: 'voice' | 'music' = 'voice') {
  const voice = kind === 'voice';
  const encoder = new Encoder({ channels: 1, sample_rate: speakRate, application: voice ? 'voip' : 'audio' });
  encoder.bitrate = voice ? 32_000 : 56_000;
  encoder.complexity = voice ? 5 : 10;
  encoder.signal = kind;
  return (samples: Int16Array): Uint8Array => encoder.encode(samples).slice();
}
// The other way round, for sound that was made here. Returns 24 kHz mono samples as bytes.
export function opusPlayer() {
  const decoder = new Decoder({ channels: 1, sample_rate: speakRate });
  return (packet: Uint8Array): Uint8Array => decoder.decode(packet).slice();
}
