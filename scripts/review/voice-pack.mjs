import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { root } from '../workspace.mjs';
import { offlineAudio } from './paired.mjs';
import { template } from './pages.mjs';

// Only called by the isolated 305 fixture. No access to a development account or microphone.
export async function writeVoiceReview(
  { samples, recordings, summary },
  build,
  directory = join(root, '.review-kits')
) {
  assert.equal(samples.length, 30);
  assert.equal(recordings.length, 30);
  const config = samples[0].config;
  const audio = [];
  const scenes = [];
  for (const [i, row] of samples.entries()) {
    const id = String(i + 1).padStart(2, '0');
    assert.equal(row.id, id);
    assert.equal(row.config, config);
    assert.ok(row.sentAt <= row.committedAt && row.committedAt <= row.displayedAt && row.displayedAt < row.playableAt);
    const { input, reply, wav } = recordings[i];
    const bytes = await wav;
    assert.ok(bytes && bytes.byteLength > 44, 'Missing audio ' + id);
    audio.push(offlineAudio(Buffer.from(bytes), 32));
    scenes.push({ id, input, reply, file: id + '.wav' });
  }
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const folder = mkdtempSync(join(directory, '305-'));
  const batch = basename(folder);
  const save = (file, value) =>
    writeFileSync(join(folder, file), Buffer.isBuffer(value) ? value : JSON.stringify(value, null, 2) + '\n', {
      flag: 'wx',
      mode: 0o600
    });
  scenes.forEach(({ file }, i) => save(file, audio[i]));
  save('scenes.json', { batch, scenes });
  if (summary) save('summary.json', { batch, ...summary });
  save('batch.json', {
    batch,
    build,
    device: '',
    encoding: 'pcm_s32le',
    sampleRateHz: 24000,
    chat: summary?.chat ?? 'voice-fixture',
    ...(summary?.voiceOrigin ? { voiceOrigin: summary.voiceOrigin } : {}),
    config,
    coldStartMs: null,
    peakMiB: null,
    interruptions: 0,
    samples
  });
  const votes = Object.fromEntries(samples.map(({ id }) => [id, null]));
  for (const reviewer of ['A', 'B']) {
    save(reviewer + '.json', { batch, reviewer, votes });
    // Preserve the change in tone across consecutive scenes for both listeners.
    const data = { batch, code: reviewer, channel: 'voice', samples: scenes };
    save(reviewer + '.html', Buffer.from(template('review.html', data)));
  }
  return folder;
}
