import type { SpeakerModel } from '@meetmomo/momo-contract';

// Experimental thresholds only. Independent recordings and room trials are still required for release.
const thresholds = {
  campplus: { reject: 0.5025, accept: 0.7005 },
  eres2netv2: { reject: 0.5629, accept: 0.7337 },
  'spectral-v1': { reject: 0.8, accept: 0.84 }
};
export const speakerDimensions = 192;

// Auricle has already confirmed speech. Reject empty, non-finite and very short fragments before inference.
export function usableSpeakerAudio(samples: Float32Array, enrollment: boolean) {
  if (samples.length < sampleRate * (enrollment ? 3 : 0.8) || samples.length > sampleRate * (enrollment ? 5 : 90))
    return false;
  let power = 0;
  for (const sample of samples) {
    if (!Number.isFinite(sample)) return false;
    power += sample * sample;
  }
  return power / samples.length >= 0.006 ** 2;
}

const sampleRate = 16_000;
const frameLength = 400; // 25 ms at 16 kHz
const hopLength = 160; // 10 ms at 16 kHz
const spectralBins = 32;
const minimumVoicedFrames = 4;
const minimumSamples = Math.round(sampleRate * 0.25);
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
  embeddingModel?: string;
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
  if (!Number.isFinite(magnitude) || magnitude < 1e-9) return false;
  for (let index = 0; index < values.length; index++) values[index] = (values[index] ?? 0) / magnitude;
  return true;
}

// sherpa-onnx returns unnormalised values. A raw dot product can saturate at 1 for unrelated speakers.
function unitVector(values: Float32Array | number[], size: number) {
  if (values.length !== size) return;
  const copy = Array.from(values);
  if (!copy.every(Number.isFinite) || !l2Normalize(copy)) return;
  return Float32Array.from(copy);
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
  if (!l2Normalize(combined)) return undefined;
  return Float32Array.from(combined);
}

export function speakerSimilarity(left: Float32Array, right: Float32Array) {
  const a = unitVector(left, left.length),
    b = unitVector(right, left.length);
  return a && b ? cosine(a, b) : 0;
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
  identityCurrent?: () => Promise<boolean>;
  onIdentityChange?: (state: SpeakerIdentityState) => Promise<void> | void;
  private identityWrite = Promise.resolve();

  private changed() {
    const result = this.onIdentityChange?.(this.exportIdentityState());
    if (result) this.identityWrite = Promise.resolve(result).catch(() => {});
  }

  async flushIdentityChanges() {
    await this.identityWrite;
  }
  private embeddingModelState: SpeakerModel | 'spectral-v1' = 'spectral-v1';
  private authorization = 0;

  get identityRevision() {
    return this.authorization;
  }

  private get dimensions() {
    return this.embeddingModelState === 'spectral-v1' ? 68 : speakerDimensions;
  }
  private get cutoff() {
    return thresholds[this.embeddingModelState];
  }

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

  get embeddingModel() {
    return this.embeddingModelState;
  }

  setEmbeddingModel(model: SpeakerModel) {
    if (!model || model === this.embeddingModelState) return false;
    this.embeddingModelState = model;
    this.clearEnrollment();
    this.setIdentityEnabled(false);
    return true;
  }

  /** Mark the beginning of a continuous call. New candidates remain pending until hangup. */
  beginIdentityCall() {
    this.identityCallOpen = true;
  }

  /** Start the 24-hour review window when the call that first heard a candidate ends. */
  endIdentityCall(now = Date.now()) {
    this.identityCallOpen = false;
    let changed = false;
    for (const candidate of this.pendingState) {
      if (candidate.expiresAt !== 0) continue;
      candidate.expiresAt = now + pendingLifetimeMs;
      changed = true;
    }
    if (changed) this.changed();
    return changed;
  }

  get pending(): SpeakerCandidate[] {
    this.purgeExpired();
    return this.pendingState.map(candidate => this.publicCandidate(candidate));
  }

  exportIdentityState(): SpeakerIdentityState {
    this.purgeExpired();
    return {
      embeddingModel: this.embeddingModelState,
      enabled: this.identityEnabledState,
      pending: this.pendingState.map(candidate => ({ ...candidate, embedding: Array.from(candidate.embedding) })),
      known: this.knownState.map(item => ({ ...item, embedding: Array.from(item.embedding) }))
    };
  }

  restoreIdentityState(state: SpeakerIdentityState) {
    const savedModel = state.embeddingModel ?? 'spectral-v1';
    if (savedModel !== this.embeddingModelState) {
      this.clearEnrollment();
      this.setIdentityEnabled(false);
      return;
    }
    this.authorization++;
    this.pendingState = state.pending.flatMap(candidate => {
      const embedding = unitVector(candidate.embedding, this.dimensions);
      return embedding && (candidate.expiresAt === 0 || candidate.expiresAt > Date.now())
        ? [{ ...candidate, embedding }]
        : [];
    });
    this.knownState = state.known.flatMap(item => {
      const embedding = unitVector(item.embedding, this.dimensions);
      return embedding && item.personId && item.label ? [{ ...item, embedding }] : [];
    });
    this.identityEnabledState = state.enabled ?? (this.pendingState.length > 0 || this.knownState.length > 0);
    this.purgeExpired();
  }

  setEnabled(enabled: boolean) {
    if (!enabled) {
      // Ending verification also closes the candidate review window on this exact verifier instance.
      this.endIdentityCall();
      this.clearEnrollment();
      this.suspendIdentity();
    }
    this.enabledState = enabled;
    this.scoreState = undefined;
  }

  // Ending a call does not revoke separately granted storage consent. A later call must opt in again.
  suspendIdentity() {
    this.authorization++;
    this.identityEnabledState = false;
    this.lastKnownState = undefined;
    this.lastKnownPersonState = undefined;
  }

  setIdentityEnabled(enabled: boolean) {
    this.authorization++;
    if (!enabled) {
      this.pendingState = [];
      this.knownState = [];
      this.lastKnownState = undefined;
      this.lastKnownPersonState = undefined;
    }
    this.identityEnabledState = enabled;
  }

  clear() {
    this.authorization++;
    this.clearEnrollment();
    this.pendingState = [];
    this.knownState = [];
    this.identityEnabledState = false;
    this.identityCallOpen = false;
    this.enabledState = false;
    this.lastKnownPersonState = undefined;
  }

  clearEnrollment() {
    this.template?.fill(0);
    for (const vector of this.embeddings) vector.fill(0);
    this.embeddings = [];
    this.template = undefined;
    this.scoreState = undefined;
    this.lastKnownState = undefined;
    this.lastKnownPersonState = undefined;
  }

  /** Add one explicit enrollment utterance. Returns false for silence or too little speech. */
  enrollSample(samples: Float32Array) {
    const embedding = speakerEmbedding(samples);
    return embedding ? this.enrollEmbedding(embedding) : false;
  }

  /** Enroll a model-produced embedding without retaining the source audio. */
  enrollEmbedding(raw: Float32Array) {
    if (!this.enabledState || this.enrolled) return false;
    const embedding = unitVector(raw, this.dimensions);
    if (!embedding || this.embeddings.some(sample => cosine(sample, embedding) <= this.cutoff.reject)) return false;
    this.embeddings.push(embedding);
    if (this.embeddings.length === 3) {
      const sum = new Array<number>(this.dimensions).fill(0);
      for (const sample of this.embeddings)
        sample.forEach((value, i) => {
          sum[i] = sum[i]! + value;
        });
      this.template = unitVector(sum, this.dimensions);
      if (!this.template) {
        this.clearEnrollment();
        return false;
      }
      for (const sample of this.embeddings) sample.fill(0);
    }
    return true;
  }

  /** Disabled means pass-through. Once enabled, fail closed until three samples are enrolled. */
  verify(samples: Float32Array) {
    return this.identify(samples).kind === 'self';
  }

  /** Classify a segment without ever returning audio or text from this module. */
  identify(samples: Float32Array) {
    if (!this.enabledState) return { kind: 'self' as const };
    const embedding = speakerEmbedding(samples);
    return embedding ? this.identifyEmbedding(embedding) : { kind: 'invalid' as const };
  }

  identifyEmbedding(
    raw: Float32Array,
    allowIdentity = true
  ):
    | { kind: 'self' }
    | { kind: 'known'; candidate: SpeakerCandidate }
    | { kind: 'unknown'; candidate?: SpeakerCandidate }
    | { kind: 'ambiguous'; candidates: SpeakerCandidate[] }
    | { kind: 'invalid' } {
    this.lastKnownState = undefined;
    this.lastKnownPersonState = undefined;
    const embedding = unitVector(raw, this.dimensions);
    if (!this.enabledState || !this.template || !embedding) {
      this.scoreState = undefined;
      return { kind: 'invalid' };
    }
    const score = cosine(this.template, embedding);
    this.scoreState = score;
    if (score >= this.cutoff.accept) return { kind: 'self' };
    if (score > this.cutoff.reject) return { kind: 'ambiguous', candidates: [] };
    if (!allowIdentity || !this.identityEnabledState) return { kind: 'unknown' };
    const matches = this.knownState
      .map(known => ({ known, score: cosine(known.embedding, embedding) }))
      .filter(match => match.score > this.cutoff.reject)
      .sort((left, right) => right.score - left.score);
    const distinctPeople = [...new Map(matches.map(match => [match.known.personId, match])).values()];
    if (distinctPeople.length > 1 || (matches[0] && matches[0].score < this.cutoff.accept)) {
      this.lastKnownState = undefined;
      this.lastKnownPersonState = undefined;
      return {
        kind: 'ambiguous',
        candidates: distinctPeople.map(({ known }) => ({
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
    this.purgeExpired();
    const possible = this.pendingState.filter(item => cosine(item.embedding, embedding) > this.cutoff.reject);
    if (possible.length > 1 || (possible[0] && cosine(possible[0].embedding, embedding) < this.cutoff.accept))
      return { kind: 'ambiguous', candidates: [] };
    return { kind: 'unknown', candidate: this.observeUnknownEmbedding(embedding) };
  }

  confirmPending(id: string, personId: string, label: string) {
    this.purgeExpired();
    const pending = this.pendingState.find(candidate => candidate.id === id);
    if (!this.identityEnabledState || !pending || !personId || !label) return false;
    this.knownState = this.knownState.filter(item => item.personId !== personId);
    this.knownState.push({
      personId,
      label,
      embedding: pending.embedding,
      ...(pending.conversationId ? { conversationId: pending.conversationId } : {})
    });
    this.pendingState = this.pendingState.filter(candidate => candidate.id !== id);
    this.changed();
    return true;
  }

  /** Keep the local display label aligned with the current relationship graph. */
  updateKnownLabels(people: readonly { personId: string; label: string }[]) {
    const labels = new Map(people.map(person => [person.personId, person.label]));
    let changed = false;
    let removed = false;
    for (const item of this.knownState) {
      const label = labels.get(item.personId);
      if (!label) {
        this.removeIdentityPerson(item.personId);
        removed = true;
        changed = true;
        continue;
      }
      if (label === item.label) continue;
      item.label = label;
      changed = true;
      if (this.lastKnownPersonState === item.personId) this.lastKnownState = label;
    }
    if (removed) this.changed();
    return changed;
  }

  get knownBindings() {
    return [...new Map(this.knownState.map(({ personId, label }) => [personId, { personId, label }])).values()];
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
    this.changed();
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
    this.changed();
    return true;
  }

  removeIdentityConversation(conversationId: string) {
    this.authorization++;
    this.pendingState = this.pendingState.filter(candidate => candidate.conversationId !== conversationId);
    const before = this.knownState.length;
    this.knownState = this.knownState.filter(item => item.conversationId !== conversationId);
    if (this.knownState.length !== before) {
      this.lastKnownState = undefined;
      this.lastKnownPersonState = undefined;
    }
  }

  removeIdentityPerson(personId: string) {
    this.authorization++;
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
    if (this.pendingState.length === before) return false;
    this.changed();
    return true;
  }

  purgeExpired(now = Date.now()) {
    this.pendingState = this.pendingState.filter(candidate => candidate.expiresAt === 0 || candidate.expiresAt > now);
  }

  private observeUnknownEmbedding(embedding: Float32Array) {
    this.purgeExpired();
    const now = Date.now();
    const existing = this.pendingState.find(candidate => cosine(candidate.embedding, embedding) >= this.cutoff.accept);
    if (existing) {
      existing.count++;
      existing.lastSeen = now;
      this.changed();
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
    this.changed();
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
