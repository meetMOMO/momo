import { afterEach, expect, test, vi } from 'vitest';
import { checks, measure } from '../src/checks.ts';
import {
  SpeakerVerifier,
  speakerEmbedding,
  speakerSimilarity,
  usableSpeakerAudio
} from '../src/speaker-verification.ts';

afterEach(() => vi.unstubAllGlobals());

test.each([
  ['site', () => new Response('<html>unrelated</html>')],
  ['route', () => new Response('Page not found', { status: 404 })],
  ['asset', () => Response.json({ app: 'other', probe: 'static-v1' })],
  ['headers', () => new Response(null, { headers: { 'X-Momo-Preview': 'static' } })]
])('does not report false success for %s', async (id, response) => {
  vi.stubGlobal('fetch', response);
  const result = await measure(checks.find(check => check.id === id));
  expect(result.passed).toBe(false);
  expect(result.detail).toBeTruthy();
});

function speakerEmbeddingForTest(samples: Float32Array) {
  const embedding = speakerEmbedding(samples);
  if (!embedding) throw new Error('test tone did not produce a speaker embedding');
  return embedding;
}

function tone(frequency: number, phase = 0) {
  return Float32Array.from({ length: 16_000 }, (_, index) => {
    const t = (index / 16_000) * Math.PI * 2 * frequency + phase;
    return 0.2 * Math.sin(t) + 0.08 * Math.sin(t * 2.01) + 0.03 * Math.sin(t * 3.03);
  });
}

test('speaker verification is disabled by default and fails closed when enabled without enrollment', () => {
  const verifier = new SpeakerVerifier();
  expect(verifier.verify(tone(180))).toBe(true);
  verifier.setEnabled(true);
  expect(verifier.verify(tone(180))).toBe(false);
});

test('speaker verification accepts an enrolled voice and rejects a different spectral profile', () => {
  const verifier = new SpeakerVerifier();
  verifier.setEnabled(true);
  for (let index = 0; index < 3; index++) expect(verifier.enrollSample(tone(180, index * 0.2))).toBe(true);
  expect(verifier.enrolled).toBe(true);
  expect(verifier.verify(tone(180, 0.6))).toBe(true);
  expect(verifier.verify(tone(420))).toBe(false);
});

test('speaker verification groups an unknown voice and lets the user bind it locally', () => {
  const verifier = new SpeakerVerifier();
  verifier.setEnabled(true);
  verifier.setIdentityEnabled(true);
  for (let index = 0; index < 3; index++) verifier.enrollSample(tone(180, index * 0.2));
  expect(verifier.identify(tone(420)).kind).toBe('unknown');
  expect(verifier.identify(tone(420, 0.4)).kind).toBe('unknown');
  expect(verifier.pending).toHaveLength(1);
  const [candidate] = verifier.pending;
  expect(candidate?.count).toBe(2);
  expect(verifier.confirmPending(candidate!.id, 'person-1', '林悦')).toBe(true);
  expect(verifier.identify(tone(420)).kind).toBe('known');
  expect(verifier.pending).toHaveLength(0);
});

test('speaker candidates keep their original expiry when the same voice returns', () => {
  const verifier = new SpeakerVerifier();
  verifier.setEnabled(true);
  verifier.setIdentityEnabled(true);
  for (let index = 0; index < 3; index++) verifier.enrollSample(tone(180, index * 0.2));

  const first = verifier.identify(tone(420));
  expect(first.kind).toBe('unknown');
  const firstExpiry = verifier.pending[0]?.expiresAt;
  expect(firstExpiry).toBeDefined();

  const second = verifier.identify(tone(420, 0.4));
  expect(second.kind).toBe('unknown');
  expect(verifier.pending).toHaveLength(1);
  expect(verifier.pending[0]?.count).toBe(2);
  expect(verifier.pending[0]?.expiresAt).toBe(firstExpiry);

  verifier.purgeExpired(firstExpiry!);
  expect(verifier.pending).toHaveLength(0);
});

test('multiple source samples for one person stay identifiable and deleting one source preserves the other', () => {
  const verifier = new SpeakerVerifier();
  verifier.setEnabled(true);
  verifier.setIdentityEnabled(true);
  for (let index = 0; index < 3; index++) verifier.enrollSample(tone(180, index * 0.2));
  verifier.restoreIdentityState({
    enabled: true,
    pending: [],
    known: [
      {
        personId: 'person-1',
        label: '林悦（姐姐）',
        embedding: Array.from(speakerEmbeddingForTest(tone(420))),
        conversationId: 'conversation-a'
      },
      {
        personId: 'person-1',
        label: '林悦（姐姐）',
        embedding: Array.from(speakerEmbeddingForTest(tone(420, 0.4))),
        conversationId: 'conversation-b'
      }
    ]
  });
  expect(verifier.identify(tone(420)).kind).toBe('known');
  expect(verifier.knownBindings).toEqual([{ personId: 'person-1', label: '林悦（姐姐）' }]);
  verifier.removeIdentityConversation('conversation-a');
  expect(verifier.identify(tone(420, 0.4)).kind).toBe('known');
  expect(verifier.lastKnownPersonId).toBe('person-1');
});

function modelVector(x: number, y = 0) {
  const vector = new Float32Array(192);
  vector.set([x, y]);
  return vector;
}

test.each(['campplus', 'eres2netv2'] as const)(
  '306 · %s compares normalized vectors, rejects invalid or uncertain inputs and never enrolls them as bystanders',
  model => {
    const verifier = new SpeakerVerifier();
    verifier.setEmbeddingModel(model);
    verifier.setEnabled(true);
    verifier.setIdentityEnabled(true);
    for (const invalid of [
      modelVector(0),
      modelVector(Infinity),
      modelVector(NaN),
      new Float32Array([1]),
      new Float32Array(0)
    ])
      expect(verifier.enrollEmbedding(invalid)).toBe(false);
    expect(verifier.sampleCount).toBe(0);
    for (const scale of [0.01, 13, 500]) expect(verifier.enrollEmbedding(modelVector(scale))).toBe(true);
    expect(verifier.identifyEmbedding(modelVector(0.001)).kind).toBe('self');
    expect(verifier.identifyEmbedding(modelVector(0)).kind).toBe('invalid');
    expect(verifier.identifyEmbedding(Float32Array.of(1, 0)).kind).toBe('invalid');
    const uncertain = modelVector(69, Math.sqrt(10000 - 69 ** 2));
    expect(speakerSimilarity(modelVector(8), uncertain)).toBeCloseTo(0.69);
    expect(verifier.identifyEmbedding(uncertain).kind).toBe('ambiguous');
    expect(verifier.pending).toHaveLength(0);
    expect(verifier.identifyEmbedding(modelVector(2, 100), false).kind).toBe('unknown');
    expect(verifier.pending).toHaveLength(0);
    expect(verifier.identifyEmbedding(modelVector(2, 100)).kind).toBe('unknown');
    expect(verifier.pending).toHaveLength(1);
    expect(verifier.confirmPending(verifier.pending[0]!.id, 'friend', '朋友')).toBe(true);
    expect(verifier.identifyEmbedding(modelVector(0, 0.01)).kind).toBe('known');
    expect(verifier.identifyEmbedding(uncertain).kind).toBe('ambiguous');
    expect(verifier.lastKnownPersonId).toBeUndefined();
  }
);

test('306 · enrollment needs 3–5 seconds and insufficient audio never reaches verification', () => {
  const clip = (length: number) => new Float32Array(length).fill(0.2);
  expect(usableSpeakerAudio(clip(47999), true)).toBe(false);
  expect(usableSpeakerAudio(clip(48000), true)).toBe(true);
  expect(usableSpeakerAudio(clip(80000), true)).toBe(true);
  expect(usableSpeakerAudio(clip(80001), true)).toBe(false);
  expect(usableSpeakerAudio(new Float32Array(48000), true)).toBe(false);
  expect(usableSpeakerAudio(clip(6000), false)).toBe(false);
});

test('changing the local embedding model clears enrollment and account voice identities', () => {
  const verifier = new SpeakerVerifier();
  verifier.setEnabled(true);
  verifier.setIdentityEnabled(true);
  verifier.setEmbeddingModel('campplus');
  for (let index = 0; index < 3; index++) expect(verifier.enrollEmbedding(modelVector(1))).toBe(true);
  expect(verifier.enrolled).toBe(true);
  expect(verifier.exportIdentityState().embeddingModel).toBe('campplus');

  verifier.restoreIdentityState({
    embeddingModel: 'eres2netv2',
    enabled: true,
    pending: [],
    known: [{ personId: 'person-1', label: '林悦', embedding: [1, 0, 0] }]
  });
  expect(verifier.enrolled).toBe(false);
  expect(verifier.identityEnabled).toBe(false);
  expect(verifier.knownBindings).toEqual([]);
});

test('turning off new-voice recording removes known matches and stale UI labels', () => {
  const verifier = new SpeakerVerifier();
  verifier.setEnabled(true);
  verifier.setIdentityEnabled(true);
  for (let index = 0; index < 3; index++) verifier.enrollSample(tone(180, index * 0.2));
  verifier.identify(tone(420));
  const [candidate] = verifier.pending;
  expect(candidate).toBeDefined();
  expect(verifier.confirmPending(candidate!.id, 'person-1', '林悦')).toBe(true);
  expect(verifier.identify(tone(420)).kind).toBe('known');
  expect(verifier.lastKnown).toBe('林悦');

  verifier.setIdentityEnabled(false);
  expect(verifier.lastKnown).toBeUndefined();
  expect(verifier.identify(tone(420)).kind).toBe('unknown');
  expect(verifier.pending).toHaveLength(0);
});

test('a confirmed speaker binding is available in the next authorized conversation and remains source-linked', () => {
  const source = new SpeakerVerifier();
  source.setIdentityConversation('conversation-a');
  source.setEnabled(true);
  source.setIdentityEnabled(true);
  for (let index = 0; index < 3; index++) source.enrollSample(tone(180, index * 0.2));
  const candidateResult = source.identify(tone(420));
  expect(candidateResult.kind).toBe('unknown');
  const candidate = source.pending[0]!;
  expect(candidate.conversationId).toBe('conversation-a');
  expect(source.confirmPending(candidate.id, 'person-1', '林悦（姐姐）')).toBe(true);

  const state = source.exportIdentityState();
  const next = new SpeakerVerifier();
  next.setIdentityConversation('conversation-b');
  next.setEnabled(true);
  for (let index = 0; index < 3; index++) next.enrollSample(tone(180, index * 0.2));
  next.restoreIdentityState(state);
  expect(next.identify(tone(420)).kind).toBe('known');
  expect(next.lastKnownPersonId).toBe('person-1');

  next.removeIdentityConversation('conversation-a');
  expect(next.identify(tone(420)).kind).toBe('unknown');
  expect(next.pending[0]?.conversationId).toBe('conversation-b');
});

test('relationship graph renames and deleted conversations update local voice bindings', () => {
  const verifier = new SpeakerVerifier();
  verifier.setIdentityConversation('conversation-a');
  verifier.setEnabled(true);
  verifier.setIdentityEnabled(true);
  for (let index = 0; index < 3; index++) verifier.enrollSample(tone(180, index * 0.2));
  const result = verifier.identify(tone(420));
  expect(result.kind).toBe('unknown');
  const candidate = verifier.pending[0];
  expect(candidate?.conversationId).toBe('conversation-a');
  expect(verifier.confirmPending(candidate!.id, 'person-1', '林悦（姐姐）')).toBe(true);
  expect(verifier.identify(tone(420)).kind).toBe('known');

  verifier.updateKnownLabels([{ personId: 'person-1', label: '林悦（同事）' }]);
  expect(verifier.lastKnown).toBe('林悦（同事）');
  verifier.removeIdentityConversation('conversation-a');
  expect(verifier.identify(tone(420)).kind).toBe('unknown');
});

test('speaker identity keeps candidates pending during a call and starts expiry after hangup', () => {
  const verifier = new SpeakerVerifier();
  verifier.setEnabled(true);
  verifier.setIdentityEnabled(true);
  for (let index = 0; index < 3; index++) verifier.enrollSample(tone(180, index * 0.2));
  verifier.beginIdentityCall();
  const result = verifier.identify(tone(420));
  expect(result.kind).toBe('unknown');
  const candidate = verifier.pending[0];
  expect(candidate?.expiresAt).toBe(0);
  const endedAt = Date.now();
  expect(verifier.endIdentityCall(endedAt)).toBe(true);
  expect(verifier.pending[0]?.expiresAt).toBe(endedAt + 24 * 60 * 60 * 1000);
});

test('ambiguous known voices are rejected without selecting a person', () => {
  const verifier = new SpeakerVerifier();
  verifier.setEnabled(true);
  verifier.setIdentityEnabled(true);
  for (let index = 0; index < 3; index++) verifier.enrollSample(tone(180, index * 0.2));
  const unknown = verifier.identify(tone(420));
  expect(unknown.kind).toBe('unknown');
  const candidate = verifier.pending[0]!;
  expect(verifier.confirmPending(candidate.id, 'person-1', '林悦')).toBe(true);
  const saved = verifier.exportIdentityState();
  verifier.restoreIdentityState({
    ...saved,
    known: [...saved.known, { ...saved.known[0]!, personId: 'person-2', label: '小王' }]
  });
  const result = verifier.identify(tone(420));
  expect(result.kind).toBe('ambiguous');
  expect(verifier.lastKnownPersonId).toBeUndefined();
});

test('voice bindings can be removed or explicitly rebound without deleting people', () => {
  const verifier = new SpeakerVerifier();
  verifier.setEnabled(true);
  verifier.setIdentityEnabled(true);
  for (let index = 0; index < 3; index++) verifier.enrollSample(tone(180, index * 0.2));
  const unknown = verifier.identify(tone(420));
  expect(unknown.kind).toBe('unknown');
  const candidate = verifier.pending[0]!;
  expect(verifier.confirmPending(candidate.id, 'person-1', '林悦')).toBe(true);
  expect(verifier.rebindVoice('person-1', 'person-2', '小王')).toBe(true);
  expect(verifier.knownBindings).toEqual([{ personId: 'person-2', label: '小王' }]);
  expect(verifier.removeVoiceBinding('person-2')).toBe(true);
  expect(verifier.knownBindings).toEqual([]);
});
