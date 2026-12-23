import assert from 'node:assert/strict';

export function voiceOptions(args) {
  const [model = '1.7b', review, ollama] = args;
  if (
    !['1.7b', '0.6b'].includes(model) ||
    args.length > 3 ||
    (review !== undefined && review !== '--review') ||
    (ollama !== undefined && ollama !== '--ollama')
  )
    throw Error('node scripts/voice-trial.mjs [1.7b|0.6b] [--review [--ollama]]');
  return { model, review: !!review, ollama: !!ollama };
}

// Keep rejected drafts, prompts, model output, account IDs and tickets out of diagnostics.
export function verifyDelivery({ browser, recordings, evidence, chat }, samples) {
  const { turns, calls } = evidence;
  for (const rows of [turns, recordings, browser.transcript, samples]) assert.equal(rows.length, 30);
  assert.equal(new Set(turns.map(t => t.conversation_id)).size, 1);
  for (const key of ['id', 'client_message_id', 'ticket', 'reply_id'])
    assert.equal(new Set(turns.map(t => t[key])).size, 30);
  const ledger = new Map(calls.map(c => [c.operation, c]));
  assert.equal(calls.length, 120);
  assert.equal(ledger.size, calls.length);
  for (const [i, t] of turns.entries()) {
    const display = browser.transcript[i];
    const spoken = recordings[i];
    const sample = samples[i];
    assert.ok(
      t.client_message_id === display.client &&
        t.reply_id === display.id &&
        t.ticket === display.ticket &&
        t.input === spoken.input &&
        t.reply === display.reply &&
        t.reply === spoken.reply &&
        t.reply_tone === spoken.tone &&
        t.reply_tone === sample.tone &&
        t.config === sample.config &&
        +new Date(t.committed_at) === sample.committedAt,
      'Unmatched delivery ' + sample.id
    );
    const expected = {
      screen: ['screen/' + t.conversation_id + '/' + display.client, chat + '/screen'],
      generation: [t.id + '/generation', chat + '/primary'],
      review: [t.id + '/review', chat + '/primary'],
      speech: [[t.id, 'Serena', t.config, t.speech_version].join('/'), t.config]
    };
    for (const [purpose, [operation, version]] of Object.entries(expected)) {
      const call = ledger.get(operation);
      assert.ok(
        call?.purpose === purpose &&
          call.outcome === 'success' &&
          call.version === version &&
          (purpose !== 'review' || call.id === spoken.attempt),
        'Unverified ' + purpose + ' ' + sample.id
      );
    }
  }
  return { approved: 30, matched: 30, calls: calls.length };
}

export function voiceSummary(samples) {
  const tones = { warm: 0, bright: 0, gentle: 0 };
  const mismatch = [];
  const late = [];
  for (const [i, row] of samples.entries()) {
    const expected = i < 10 ? 'warm' : i < 20 ? 'bright' : 'gentle';
    if (row.tone !== expected) mismatch.push(row.id);
    if (Object.hasOwn(tones, row.tone)) tones[row.tone]++;
    if (row.playableAt - row.committedAt > 3000 || row.playableAt - row.sentAt > 8000) late.push(row.id);
  }
  const textFirst = samples.filter(
    r => r.sentAt <= r.committedAt && r.committedAt <= r.displayedAt && r.displayedAt < r.playableAt
  ).length;
  const p95 = key => (samples.length === 30 ? samples.map(r => r.playableAt - r[key]).sort((a, b) => a - b)[28] : null);
  const commitP95Ms = p95('committedAt'),
    sendP95Ms = p95('sentAt');
  const timingPassed = samples.length === 30 && textFirst === 30 && commitP95Ms <= 3000 && sendP95Ms <= 8000;
  return {
    samples: samples.length,
    textFirst,
    tones,
    mismatch,
    late,
    commitP95Ms,
    sendP95Ms,
    timingPassed,
    automatedPassed: timingPassed && mismatch.length === 0
  };
}
