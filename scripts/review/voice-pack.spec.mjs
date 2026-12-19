import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import { writeVoiceReview } from './voice-pack.mjs';

function prepare(t) {
  const dir = mkdtempSync(join(tmpdir(), 'momo-voice-kit-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const samples = Array.from({ length: 30 }, (_, i) => ({
    id: String(i + 1).padStart(2, '0'),
    config: 'test',
    sentAt: i + 1,
    committedAt: i + 2,
    displayedAt: i + 3,
    playableAt: i + 4
  }));
  const recordings = samples.map(({ id }, i) => {
    const data = Buffer.alloc(46);
    data.write('RIFF', 0);
    data.write('WAVEfmt ', 8);
    data.write('data', 36);
    data[20] = 1;
    data[22] = 1;
    data[34] = 16;
    data[44] = i;
    return { input: 'Question ' + id, reply: 'Reply ' + id, wav: Promise.resolve(data.buffer) };
  });
  return { dir, samples, recordings };
}

test('305 · the offline copy preserves the original PCM and keeps both votes blank', async t => {
  const { dir, samples, recordings } = prepare(t);
  const folder = await writeVoiceReview({ samples, recordings }, 'test-build', dir);
  const read = file => JSON.parse(readFileSync(join(folder, file), 'utf8'));
  const batch = basename(folder);
  const meta = read('batch.json');
  assert.equal(meta.batch, batch);
  assert.deepEqual(meta.samples, samples);
  assert.equal(meta.coldStartMs, null);
  for (const code of ['A', 'B']) {
    const votes = Object.fromEntries(samples.map(({ id }) => [id, null]));
    assert.deepEqual(read(code + '.json'), { batch, reviewer: code, votes });
    const html = readFileSync(join(folder, code + '.html'), 'utf8');
    assert.ok(html.includes(batch) && !html.includes('test-build'));
  }
  for (const [i, scene] of read('scenes.json').scenes.entries()) {
    const data = readFileSync(join(folder, scene.file));
    assert.equal(data.readUInt32LE(40), 2);
    assert.equal(data[44], i);
    assert.equal(scene.reply, recordings[i].reply);
  }
});

test('305 · no pack for a missing recording, mixed configuration or duplicate ID', async t => {
  const { dir, samples, recordings } = prepare(t);
  const run = () => writeVoiceReview({ samples, recordings }, 'test-build', dir);
  samples[29].id = '01';
  await assert.rejects(run());
  samples[29].id = '30';
  samples[29].config = 'other';
  await assert.rejects(run());
  samples[29].config = 'test';
  recordings[29].wav = Promise.resolve(null);
  await assert.rejects(run());
  assert.deepEqual(readdirSync(dir), []);
});

test('305 · the ballot hides the chat model, local identifiers and failure metadata', async t => {
  const { dir, samples, recordings } = prepare(t);
  recordings[0].attempt = 'private-attempt';
  const summary = { chat: 'qwen3:8b', mismatch: ['07'], automatedPassed: false };
  const folder = await writeVoiceReview({ samples, recordings, summary }, 'test-build', dir);
  const meta = JSON.parse(readFileSync(join(folder, 'batch.json'), 'utf8'));
  assert.equal(meta.chat, summary.chat);
  assert.deepEqual(JSON.parse(readFileSync(join(folder, 'summary.json'), 'utf8')), { batch: meta.batch, ...summary });
  for (const file of ['A.html', 'B.html', 'scenes.json']) {
    assert.doesNotMatch(readFileSync(join(folder, file), 'utf8'), /private-attempt|qwen3:8b|automatedPassed|mismatch/);
  }
});
