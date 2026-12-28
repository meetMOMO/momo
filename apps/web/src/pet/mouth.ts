// The mouth while a reply is read aloud: how far it is open and which sound it seems to make, taken from the loudness.
export type Mouth = { shape: 'aa' | 'oh' | 'ee' | 'ou'; open: number };
export type Talking = { read(seconds: number): Mouth | undefined; stop(): void };

// Nothing to listen to: a reply that is only shown, or a browser that does not let a page hear its own player.
function pretend(at: number): Mouth | undefined {
  const syllable = Math.floor(at * 5.5);
  // A breath now and then.
  if (syllable % 9 === 8) return;
  const open = Math.sin((at * 5.5 - syllable) * Math.PI) * (0.55 + 0.45 * Math.abs(Math.sin(syllable * 2.4)));
  return { shape: (['aa', 'ee', 'oh', 'aa', 'ou'] as const)[syllable % 5]!, open };
}

type Player = HTMLAudioElement & { captureStream?: () => MediaStream };
let context: AudioContext | undefined;

export function talk(player?: Player): Talking {
  let ears: { analyser: AnalyserNode; source: MediaStreamAudioSourceNode } | undefined;
  let at = 0;
  let peak = 0.08;
  let level = 0;
  let held = 0;
  let shape: Mouth['shape'] = 'aa';
  const wave = new Float32Array(1024);
  const bands = new Uint8Array(512);
  // A copy of the sound. Taking the player itself into the audio graph could leave it silent.
  function listen() {
    const stream = player?.captureStream?.();
    if (ears || !stream?.getAudioTracks().length) return;
    context ??= new AudioContext();
    void context.resume();
    const analyser = context.createAnalyser();
    analyser.fftSize = wave.length;
    analyser.smoothingTimeConstant = 0.3;
    const source = context.createMediaStreamSource(stream);
    source.connect(analyser);
    ears = { analyser, source };
  }
  const hear = () => {
    try {
      listen();
    } catch {
      // Then it moves without hearing.
    }
  };
  player?.addEventListener('playing', hear);
  if (player && !player.paused) hear();

  function heard(seconds: number, analyser: AnalyserNode, rate: number): Mouth | undefined {
    analyser.getFloatTimeDomainData(wave);
    let sum = 0;
    for (const sample of wave) sum += sample * sample;
    const loudness = Math.sqrt(sum / wave.length);
    // Follows the loudest of the last seconds, so a quiet voice opens the mouth too.
    peak = Math.max(loudness, peak * Math.exp(-seconds / 6), 0.02);
    const next = Math.min(1, Math.max(0, (loudness / peak - 0.12) / 0.75));
    level += (next - level) * (1 - Math.exp(-seconds * (next > level ? 30 : 14)));
    if (level < 0.05) return;
    held -= seconds;
    if (held <= 0) {
      held = 0.09;
      analyser.getByteFrequencyData(bands);
      const width = rate / wave.length;
      const energy = (from: number, to: number) => {
        const part = bands.subarray(Math.round(from / width), Math.round(to / width));
        return part.reduce((total, value) => total + value, 0) / part.length;
      };
      const low = energy(150, 500) + 1;
      const middle = energy(600, 1400);
      const high = energy(1900, 3600);
      shape = high > low * 0.8 && high > middle ? 'ee' : middle > low * 0.75 ? 'aa' : level > 0.5 ? 'oh' : 'ou';
    }
    return { shape, open: level };
  }

  return {
    read(seconds) {
      at += seconds;
      if (!player) return pretend(at);
      // Still loading, or between two parts.
      if (player.paused || player.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
      return ears && context?.state === 'running' ? heard(seconds, ears.analyser, context.sampleRate) : pretend(at);
    },
    stop() {
      player?.removeEventListener('playing', hear);
      ears?.source.disconnect();
      ears = undefined;
      // The pet stays on the screen all day. An open context would keep the sound card busy.
      void context?.suspend();
    }
  };
}
