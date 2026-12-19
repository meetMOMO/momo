import { Auricle, peakWindowDbfs } from 'auricle';

export type CaptureProblem = 'permission' | 'unsupported' | 'detector' | 'duration';
export type Activity = 'listening' | 'candidate' | 'speaking';

const maxSamples = 90 * 16000;
const frameTimeoutMs = 5000;

// The pinned Auricle patch lets us own the permission race and drain an unfinished
// segment with silence after releasing the mic. Its WASM is bundled by Vite.
export async function capture(
  signal: AbortSignal,
  manual: boolean,
  activity: (state: Activity) => void,
  segment: (samples: Float32Array) => void,
  fail: (problem: CaptureProblem) => void
) {
  if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode || !window.WebAssembly) {
    fail('unsupported');
    return;
  }
  const detector = await Auricle.create({
    mode: 'vad',
    loopback: 'off',
    async openMic() {
      signal.throwIfAborted();
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false, channelCount: 1 }
      });
      const release = () => stream.getTracks().forEach(track => track.stop());
      if (signal.aborted) release();
      signal.throwIfAborted();
      signal.addEventListener('abort', release, { once: true });
      for (const track of stream.getAudioTracks())
        track.addEventListener('ended', () => fail('permission'), { signal });
      return stream;
    }
  });
  signal.throwIfAborted();
  let confirmed = false;
  let start = 0;
  let lastEnd = -1;
  let elapsed = 0;
  let drainUntil = 0;
  let timeout: number;
  function expectProgress(withinMs: number) {
    clearTimeout(timeout);
    timeout = window.setTimeout(() => fail('detector'), withinMs);
  }
  expectProgress(30000);
  const pieces: Float32Array[] = [];
  let length = 0;
  const stop = () => {
    clearTimeout(timeout);
    detector.stop();
    pieces.length = 0;
  };
  signal.addEventListener('abort', stop, { once: true });
  detector.on('error', () => fail('detector'));
  detector.on('event', ({ name, tMs }) => {
    if (signal.aborted) return;
    if (name === 'speech_candidate') {
      start = tMs;
      activity('candidate');
    } else if (name === 'speech_confirmed') {
      confirmed = true;
      activity('speaking');
    } else if (name === 'misfire') {
      confirmed = false;
      activity('listening');
    }
  });
  detector.on('speechEnd', ({ samples, endMs }) => {
    if (signal.aborted || !confirmed || endMs <= lastEnd) return;
    lastEnd = endMs;
    confirmed = false;
    activity('listening');
    if (peakWindowDbfs(samples) < -45) return;
    if (length + samples.length > maxSamples) return fail('duration');
    if (manual) {
      pieces.push(samples);
      length += samples.length;
    } else segment(samples);
  });
  detector.on('frame', ({ tMs }) => {
    elapsed = tMs;
    if (signal.aborted) return;
    if (!drainUntil) {
      // Silent audio also produces frames. A stalled worker must not leave a live microphone
      // waiting forever. The detector runs independently of ASR and submission requests.
      expectProgress(frameTimeoutMs);
      if (manual ? elapsed > 90000 : confirmed && elapsed - start > 90000) fail('duration');
      return;
    }
    if (elapsed < drainUntil) return;
    drainUntil = Infinity;
    if (confirmed) return fail('detector');
    const combined = new Float32Array(length);
    let offset = 0;
    for (const piece of pieces) {
      combined.set(piece, offset);
      offset += piece.length;
    }
    stop();
    segment(combined);
  });
  try {
    await detector.start();
    if (signal.aborted) return stop();
    expectProgress(frameTimeoutMs);
    // Separate utterances after sustained silence, tolerating short mid-sentence pauses.
    detector.setThresholds(0, 0.5, 0.35, 864, 160);
    activity('listening');
    return () => {
      // finishCapture stops all tracks immediately, then supplies 48 silent 32 ms frames.
      drainUntil = elapsed + 1408;
      expectProgress(3000);
      detector.finishCapture();
    };
  } catch (error) {
    stop();
    if (!signal.aborted)
      fail(
        error instanceof DOMException && /NotAllowed|NotFound|NotReadable/.test(error.name) ? 'permission' : 'detector'
      );
  }
}
