/**
 * Small, local-only speaker gate for the voice call path.
 *
 * This intentionally keeps only a normalized acoustic embedding in memory. It does not
 * write audio, embeddings, scores, or account data to storage. The gate is disabled by
 * default and is only consulted by the continuous-call path when the user enables it.
 */

const sampleRate = 16_000;
const frameLength = 400; // 25 ms at 16 kHz
const hopLength = 160; // 10 ms at 16 kHz
const spectralBins = 32;
const minimumVoicedFrames = 4;
const minimumSamples = Math.round(sampleRate * 0.25);
const matchThreshold = 0.84;
const pendingLifetimeMs = 24 * 60 * 60 * 1000;

export type SpeakerCandidate = {
  id: string;
  count: number;
  firstSeen: number;
  lastSeen: number;
  expiresAt: number;
  personId?: string;
  label?: string;
  conversationId?: string;
};
export type SpeakerIdentityState = {
  enabled?: boolean;
  pending: Array<SpeakerCandidate & { embedding: number[] }>;
  known: Array<{ personId: string; label: string; embedding: number[]; conversationId?: string }>;
};

type PendingEmbedding = SpeakerCandidate & { embedding: Float32Array };
type KnownEmbedding = { personId: string; label: string; embedding: Float32Array; conversationId?: string };

function l2Normalize(values: number[]) {
  let magnitude = 0;
  for (const value of values) magnitude += value * value;
  magnitude = Math.sqrt(magnitude);
  if (!Number.isFinite(magnitude) || magnitude < 1e-9) return;
  for (let index = 0; index < values.length; index++) values[index] = (values[index] ?? 0) / magnitude;
}

function cosine(left: Float32Array, right: Float32Array) {
  if (left.length !== right.length || left.length === 0) return 0;
  let score = 0;
  for (let index = 0; index < left.length; index++) score += (left[index] ?? 0) * (right[index] ?? 0);
  return Math.max(-1, Math.min(1, score));
}

/** Extract a compact spectral embedding without leaving the browser. */
export function speakerEmbedding(samples: Float32Array): Float32Array | undefined {
  if (samples.length < minimumSamples) return undefined;
  const frames: number[][] = [];
  for (let offset = 0; offset + frameLength <= samples.length; offset += hopLength) {
    const frame = new Float64Array(frameLength);
    let energy = 0;
    let crossings = 0;
    let previous = 0;
    for (let index = 0; index < frameLength; index++) {
      const input = samples[offset + index] ?? 0;
      const window = 0.54 - 0.46 * Math.cos((2 * Math.PI * index) / (frameLength - 1));
      const value = input * window;
      frame[index] = value;
      energy += value * value;
      if (index > 0 && value < 0 !== previous < 0) crossings++;
      previous = value;
    }
    const rms = Math.sqrt(energy / frameLength);
    // Keep the embedding focused on voiced content and ignore detector padding.
    if (!Number.isFinite(rms) || rms < 0.006) continue;

    const spectrum: number[] = [];
    let spectralEnergy = 0;
    for (let bin = 1; bin <= spectralBins; bin++) {
      let real = 0;
      let imaginary = 0;
      const frequency = (2 * Math.PI * bin) / frameLength;
      for (let index = 0; index < frameLength; index++) {
        const angle = frequency * index;
        const value = frame[index] ?? 0;
        real += value * Math.cos(angle);
        imaginary -= value * Math.sin(angle);
      }
      const power = real * real + imaginary * imaginary;
      spectrum.push(Math.log1p(power));
      spectralEnergy += power;
    }
    if (spectralEnergy < 1e-8) continue;
    const mean = spectrum.reduce((sum, value) => sum + value, 0) / spectrum.length;
    const vector = spectrum.map(value => value - mean);
    // Add two stable, content-independent voice cues. Energy is logarithmic so that
    // microphone distance has less influence, while crossings roughly track pitch.
    vector.push(Math.log(rms + 1e-5), crossings / frameLength);
    frames.push(vector);
  }
  if (frames.length < minimumVoicedFrames) return undefined;

  const dimensions = frames[0]!.length;
  const mean = new Array<number>(dimensions).fill(0);
  for (const frame of frames)
    for (let index = 0; index < dimensions; index++) mean[index] = (mean[index] ?? 0) + (frame[index] ?? 0);
  for (let index = 0; index < dimensions; index++) mean[index] = (mean[index] ?? 0) / frames.length;
  const deviation = new Array<number>(dimensions).fill(0);
  for (const frame of frames)
    for (let index = 0; index < dimensions; index++) {
      const delta = (frame[index] ?? 0) - (mean[index] ?? 0);
      deviation[index] = (deviation[index] ?? 0) + delta * delta;
    }
  for (let index = 0; index < dimensions; index++) deviation[index] = Math.sqrt(deviation[index]! / frames.length);

  const combined = [...mean, ...deviation];
  l2Normalize(combined);
  if (!combined.every(Number.isFinite)) return undefined;
  return Float32Array.from(combined);
}

export function speakerSimilarity(left: Float32Array, right: Float32Array) {
  return cosine(left, right);
}

export class SpeakerVerifier {
  private identityConversation?: string;
  private enabledState = false;
  private identityEnabledState = false;
  private embeddings: Float32Array[] = [];
  private template?: Float32Array;
  private scoreState?: number;
  private pendingState: PendingEmbedding[] = [];
  private knownState: KnownEmbedding[] = [];
  private lastKnownState?: string;
  private lastKnownPersonState?: string;
  private identityCallOpen = false;

  get enabled() {
    return this.enabledState;
  }

  get enrolled() {
    return this.template !== undefined;
  }

  get identityEnabled() {
    return this.identityEnabledState;
  }

  get sampleCount() {
    return this.embeddings.length;
  }

  get lastScore() {
    return this.scoreState;
  }

  get lastKnown() {
    return this.lastKnownState;
  }

  get lastKnownPersonId() {
    return this.lastKnownPersonState;
  }

  setIdentityConversation(conversationId?: string) {
    this.identityConversation = conversationId;
  }

  /** Mark the beginning of a continuous call. New candidates remain pending until hangup. */
  beginIdentityCall() {
    if (!this.identityEnabledState) return;
    this.identityCallOpen = true;
  }

  /** Start the 24-hour review window when the call that first heard a candidate ends. */
  endIdentityCall(now = Date.now()) {
    if (!this.identityCallOpen) return false;
    this.identityCallOpen = false;
    let changed = false;
    for (const candidate of this.pendingState) {
      if (candidate.expiresAt !== 0) continue;
      candidate.expiresAt = now + pendingLifetimeMs;
      changed = true;
    }
    return changed;
  }

  get pending(): SpeakerCandidate[] {
    this.purgeExpired();
    return this.pendingState.map(candidate => this.publicCandidate(candidate));
  }

  exportIdentityState(): SpeakerIdentityState {
    this.purgeExpired();
    return {
      enabled: this.identityEnabledState,
      pending: this.pendingState.map(candidate => ({ ...candidate, embedding: Array.from(candidate.embedding) })),
      known: this.knownState.map(item => ({ ...item, embedding: Array.from(item.embedding) }))
    };
  }

  restoreIdentityState(state: SpeakerIdentityState) {
    const validVector = (vector: number[]) =>
      vector.length > 0 && vector.length <= 256 && vector.every(value => Number.isFinite(value));
    this.pendingState = state.pending
      .filter(
        candidate => validVector(candidate.embedding) && (candidate.expiresAt === 0 || candidate.expiresAt > Date.now())
      )
      .map(candidate => ({ ...candidate, embedding: Float32Array.from(candidate.embedding) }));
    this.knownState = state.known
      .filter(item => !!item.personId && !!item.label && validVector(item.embedding))
      .map(item => ({ ...item, embedding: Float32Array.from(item.embedding) }));
    this.identityEnabledState = state.enabled ?? (this.pendingState.length > 0 || this.knownState.length > 0);
    this.purgeExpired();
  }

  setEnabled(enabled: boolean) {
    if (!enabled) {
      this.clearEnrollment();
      this.setIdentityEnabled(false);
    }
    this.enabledState = enabled;
    this.scoreState = undefined;
  }

  setIdentityEnabled(enabled: boolean) {
    if (!enabled) {
      this.identityCallOpen = false;
      this.pendingState = [];
      this.knownState = [];
      this.lastKnownState = undefined;
      this.lastKnownPersonState = undefined;
    }
    this.identityEnabledState = enabled;
  }

  clear() {
    this.clearEnrollment();
    this.pendingState = [];
    this.knownState = [];
    this.identityEnabledState = false;
    this.identityCallOpen = false;
    this.enabledState = false;
    this.lastKnownPersonState = undefined;
  }

  clearEnrollment() {
    this.embeddings = [];
    this.template = undefined;
    this.scoreState = undefined;
    this.lastKnownState = undefined;
    this.lastKnownPersonState = undefined;
  }

  /** Add one explicit enrollment utterance. Returns false for silence or too little speech. */
  enrollSample(samples: Float32Array) {
    const embedding = speakerEmbedding(samples);
    if (!embedding) return false;
    this.embeddings.push(embedding);
    if (this.embeddings.length >= 3) {
      const average = new Array<number>(embedding.length).fill(0);
      for (const item of this.embeddings)
        for (let index = 0; index < average.length; index++)
          average[index] = (average[index] ?? 0) + (item[index] ?? 0);
      for (let index = 0; index < average.length; index++)
        average[index] = (average[index] ?? 0) / this.embeddings.length;
      l2Normalize(average);
      this.template = Float32Array.from(average);
    }
    return true;
  }

  /** Disabled means pass-through. Once enabled, fail closed until three samples are enrolled. */
  verify(samples: Float32Array) {
    return this.identify(samples).kind === 'self';
  }

  /** Classify a segment without ever returning audio or text from this module. */
  identify(
    samples: Float32Array
  ):
    | { kind: 'self' }
    | { kind: 'known'; candidate: SpeakerCandidate }
    | { kind: 'unknown'; candidate?: SpeakerCandidate }
    | { kind: 'ambiguous'; candidates: SpeakerCandidate[] }
    | { kind: 'invalid' } {
    if (!this.enabledState) return { kind: 'self' };
    if (!this.template) {
      this.scoreState = undefined;
      return { kind: 'invalid' };
    }
    const embedding = speakerEmbedding(samples);
    if (!embedding) {
      this.scoreState = 0;
      return { kind: 'invalid' };
    }
    const score = cosine(this.template, embedding);
    this.scoreState = score;
    if (score >= matchThreshold) return { kind: 'self' };
    const matches = this.knownState
      .map(known => ({ known, score: cosine(known.embedding, embedding) }))
      .filter(match => match.score >= matchThreshold)
      .sort((left, right) => right.score - left.score);
    if (matches.length > 1) {
      this.lastKnownState = undefined;
      this.lastKnownPersonState = undefined;
      return {
        kind: 'ambiguous',
        candidates: matches.map(({ known }) => ({
          id: known.personId,
          count: 1,
          firstSeen: Date.now(),
          lastSeen: Date.now(),
          expiresAt: Date.now() + pendingLifetimeMs,
          personId: known.personId,
          label: known.label
        }))
      };
    }
    const match = matches[0];
    if (match) {
      const { known } = match;
      this.lastKnownState = known.label;
      this.lastKnownPersonState = known.personId;
      return {
        kind: 'known',
        candidate: {
          id: known.personId,
          count: 1,
          firstSeen: Date.now(),
          lastSeen: Date.now(),
          expiresAt: Date.now() + pendingLifetimeMs,
          personId: known.personId,
          label: known.label
        }
      };
    }
    this.lastKnownState = undefined;
    this.lastKnownPersonState = undefined;
    if (!this.identityEnabledState) return { kind: 'unknown' };
    return { kind: 'unknown', candidate: this.observeUnknownEmbedding(embedding) };
  }

  /** Store a rejected voice as a short-lived in-memory candidate for user confirmation. */
  observeUnknown(samples: Float32Array) {
    if (!this.identityEnabledState) return undefined;
    const embedding = speakerEmbedding(samples);
    return embedding ? this.observeUnknownEmbedding(embedding) : undefined;
  }

  confirmPending(id: string, personId: string, label: string) {
    this.purgeExpired();
    const pending = this.pendingState.find(candidate => candidate.id === id);
    if (!pending) return false;
    this.knownState = this.knownState.filter(item => item.personId !== personId);
    this.knownState.push({
      personId,
      label,
      embedding: pending.embedding,
      ...(pending.conversationId ? { conversationId: pending.conversationId } : {})
    });
    this.pendingState = this.pendingState.filter(candidate => candidate.id !== id);
    return true;
  }

  /** Keep the local display label aligned with the current relationship graph. */
  updateKnownLabels(people: readonly { personId: string; label: string }[]) {
    const labels = new Map(people.map(person => [person.personId, person.label]));
    let changed = false;
    for (const item of this.knownState) {
      const label = labels.get(item.personId);
      if (!label || label === item.label) continue;
      const previous = item.label;
      item.label = label;
      changed = true;
      if (this.lastKnownState === previous) this.lastKnownState = label;
    }
    return changed;
  }

  get knownBindings() {
    return this.knownState.map(({ personId, label }) => ({ personId, label }));
  }

  /** Remove only a voice binding while keeping the relationship-graph person. */
  removeVoiceBinding(personId: string) {
    const before = this.knownState.length;
    this.knownState = this.knownState.filter(item => item.personId !== personId);
    if (this.knownState.length === before) return false;
    if (this.lastKnownPersonState === personId) {
      this.lastKnownState = undefined;
      this.lastKnownPersonState = undefined;
    }
    return true;
  }

  /** Move a voice binding to another confirmed person after explicit user choice. */
  rebindVoice(personId: string, nextPersonId: string, label: string) {
    if (!personId || !nextPersonId || personId === nextPersonId) return false;
    const current = this.knownState.find(item => item.personId === personId);
    if (!current) return false;
    this.knownState = this.knownState.filter(item => item.personId !== personId && item.personId !== nextPersonId);
    this.knownState.push({
      personId: nextPersonId,
      label,
      embedding: current.embedding,
      ...(current.conversationId ? { conversationId: current.conversationId } : {})
    });
    if (this.lastKnownPersonState === personId) {
      this.lastKnownPersonState = nextPersonId;
      this.lastKnownState = label;
    }
    return true;
  }

  removeIdentityConversation(conversationId: string) {
    this.pendingState = this.pendingState.filter(candidate => candidate.conversationId !== conversationId);
    const before = this.knownState.length;
    this.knownState = this.knownState.filter(item => item.conversationId !== conversationId);
    if (this.knownState.length !== before) {
      this.lastKnownState = undefined;
      this.lastKnownPersonState = undefined;
    }
  }

  removeIdentityPerson(personId: string) {
    this.pendingState = this.pendingState.filter(candidate => candidate.personId !== personId);
    const before = this.knownState.length;
    this.knownState = this.knownState.filter(item => item.personId !== personId);
    if (this.knownState.length !== before) {
      this.lastKnownState = undefined;
      this.lastKnownPersonState = undefined;
    }
  }

  rejectPending(id: string) {
    const before = this.pendingState.length;
    this.pendingState = this.pendingState.filter(candidate => candidate.id !== id);
    return this.pendingState.length !== before;
  }

  purgeExpired(now = Date.now()) {
    this.pendingState = this.pendingState.filter(candidate => candidate.expiresAt === 0 || candidate.expiresAt > now);
  }

  private observeUnknownEmbedding(embedding: Float32Array) {
    this.purgeExpired();
    const now = Date.now();
    const existing = this.pendingState.find(candidate => cosine(candidate.embedding, embedding) >= matchThreshold);
    if (existing) {
      existing.count++;
      existing.lastSeen = now;
      return this.publicCandidate(existing);
    }
    const candidate: PendingEmbedding = {
      id:
        typeof globalThis.crypto?.randomUUID === 'function'
          ? globalThis.crypto.randomUUID()
          : `speaker-${now}-${Math.random()}`,
      count: 1,
      firstSeen: now,
      lastSeen: now,
      expiresAt: this.identityCallOpen ? 0 : now + pendingLifetimeMs,
      ...(this.identityConversation ? { conversationId: this.identityConversation } : {}),
      embedding
    };
    this.pendingState.push(candidate);
    return this.publicCandidate(candidate);
  }

  private publicCandidate(candidate: PendingEmbedding): SpeakerCandidate {
    return {
      id: candidate.id,
      count: candidate.count,
      firstSeen: candidate.firstSeen,
      lastSeen: candidate.lastSeen,
      expiresAt: candidate.expiresAt,
      ...(candidate.personId ? { personId: candidate.personId } : {}),
      ...(candidate.label ? { label: candidate.label } : {}),
      ...(candidate.conversationId ? { conversationId: candidate.conversationId } : {})
    };
  }
}
