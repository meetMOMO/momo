import { afterEach, expect, test, vi } from 'vitest';
import { checks, measure } from '../src/checks.ts';
import { SpeakerVerifier } from '../src/speaker-verification.ts';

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
