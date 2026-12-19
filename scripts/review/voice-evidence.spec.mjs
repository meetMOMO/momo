import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifyDelivery, voiceOptions, voiceSummary } from './voice-evidence.mjs';

function fixture() {
  const chat = 'qwen3:8b';
  const turns = [],
    calls = [],
    transcript = [],
    recordings = [],
    samples = [];
  for (let i = 0; i < 30; i++) {
    const id = String(i + 1).padStart(2, '0');
    const client = 'client-' + id,
      ticket = 'ticket-' + id,
      input = 'synthetic-' + id,
      reply = 'approved-' + id;
    const tone = i < 10 ? 'warm' : i < 20 ? 'bright' : 'gentle';
    turns.push({
      id,
      client_message_id: client,
      conversation_id: 'room',
      ticket,
      reply_id: 'reply-' + id,
      input,
      reply,
      reply_tone: tone,
      config: 'mlx',
      speech_version: 4,
      committed_at: new Date(5001 + i)
    });
    for (const [purpose, operation, version] of [
      ['screen', 'screen/room/' + client, chat + '/screen'],
      ['generation', id + '/generation', chat + '/primary'],
      ['review', id + '/review', chat + '/primary'],
      ['speech', id + '/Serena/mlx/4', 'mlx']
    ])
      calls.push({ id: purpose + '-' + id, operation, version, purpose, outcome: 'success' });
    transcript.push({ client, id: 'reply-' + id, ticket, reply });
    recordings.push({ input, reply, tone, attempt: 'review-' + id });
    samples.push({
      id,
      config: 'mlx',
      tone,
      sentAt: i + 1,
      committedAt: i + 5001,
      displayedAt: i + 5101,
      playableAt: i + 8001
    });
  }
  return { samples, capture: { chat, browser: { transcript }, recordings, evidence: { turns, calls } } };
}

test('305 · local generation requires both explicit flags', () => {
  assert.deepEqual(voiceOptions([]), { model: '1.7b', ollama: false, review: false });
  assert.equal(voiceOptions(['1.7b', '--review']).ollama, false);
  assert.equal(voiceOptions(['0.6b', '--review', '--ollama']).ollama, true);
  for (const args of [
    ['other'],
    ['1.7b', '--ollama'],
    ['0.6b', '--review', '--cloud'],
    ['1.7b', '--review', '--ollama', 'extra']
  ])
    assert.throws(() => voiceOptions(args));
});

test('305 · every approved attempt must match the exact committed, displayed and spoken reply', () => {
  const { samples, capture } = fixture();
  assert.deepEqual(verifyDelivery(capture, samples), { approved: 30, matched: 30, calls: 120 });
  for (const edit of [
    f => (f.recordings[1].reply = 'private input'),
    f => (f.recordings[1].attempt = 'review-03'),
    f => (f.browser.transcript[1].ticket = 'ticket-03'),
    f => (f.browser.transcript[1].client = 'client-03'),
    f => (f.browser.transcript[1].reply = 'private input'),
    f => (f.evidence.turns[1].reply_tone = 'bright'),
    f => (f.evidence.turns[1].speech_version = 5),
    f => (f.evidence.calls[6].outcome = 'failed'),
    f => (f.evidence.calls[8].version = 'voice-fixture/screen'),
    f => f.evidence.calls.pop()
  ]) {
    const broken = structuredClone(capture);
    edit(broken);
    assert.throws(
      () => verifyDelivery(broken, samples),
      e => !e.message.includes('private input')
    );
  }
});

test('305 · retain only anonymous latency and tone failures, never make up missing rows', () => {
  const { samples } = fixture();
  assert.equal(voiceSummary(samples).timingPassed, true);
  samples[0].tone = 'gentle';
  assert.equal(voiceSummary(samples).automatedPassed, false);
  samples[0].playableAt++;
  samples[1].playableAt++;
  const summary = voiceSummary(samples);
  assert.deepEqual(summary.tones, { warm: 9, bright: 10, gentle: 11 });
  assert.deepEqual(summary.mismatch, ['01']);
  assert.deepEqual(summary.late, ['01', '02']);
  assert.equal(summary.timingPassed, false);
  const partial = voiceSummary(samples.slice(0, 1));
  assert.equal(partial.commitP95Ms, null);
  assert.equal(partial.sendP95Ms, null);
  assert.equal(partial.timingPassed, false);
});
