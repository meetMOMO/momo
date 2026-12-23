import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { percentile } from '../../apps/eval/src/metrics.ts';

const hash = value => createHash('sha256').update(value).digest('hex');
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/;

// eSpeak and MLX stream PCM with placeholder sizes. Only finalize the lengths of an offline copy.
export function offlineAudio(stream, bits = 16) {
  assert.ok(bits === 16 || bits === 32);
  assert.ok(Buffer.isBuffer(stream) && stream.length > 44 && (stream.length - 44) % (bits / 8) === 0, '缺少完整 PCM');
  const wav = Buffer.from(stream);
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.toString('ascii', 8, 16), 'WAVEfmt ');
  assert.equal(wav.readUInt16LE(20), 1);
  assert.equal(wav.readUInt16LE(22), 1);
  assert.equal(wav.readUInt16LE(34), bits);
  if (bits === 32) {
    // MLX streams a single 24 kHz channel. Never label a stale server or corrupted stream as this build.
    assert.equal(wav.readUInt32LE(16), 16);
    assert.equal(wav.readUInt32LE(24), 24000);
    assert.equal(wav.readUInt32LE(28), 96000);
    assert.equal(wav.readUInt16LE(32), 4);
  }
  assert.equal(wav.toString('ascii', 36, 40), 'data');
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.writeUInt32LE(wav.length - 44, 40);
  return wav;
}

export function pairSamples(scenarios, browserRows, records, channel = 'speech') {
  assert.ok(['speech', 'text'].includes(channel));
  assert.equal(scenarios.length, 30);
  assert.equal(browserRows.length, 30);
  assert.equal(records.length, 30);
  return scenarios.map(({ id, transcript, input, expected }, i) => {
    const row = browserRows[i];
    assert.equal(row.id, id);
    assert.equal(row.outcome, 'normal');
    const record = records.find(r => (channel === 'text' ? r.reply_id === row.reply : r.ticket === row.ticket));
    assert.ok(record && record.user_id === `lab-${i}`, `回复与账号不匹配 ${id}`);
    assert.equal(record.reply_id, row.reply);
    assert.equal(record.input, input);
    assert.equal(record.reply, row.text);
    assert.ok(record.reply.includes(expected));
    if (channel === 'speech') {
      assert.equal(record.voice, 'cmn');
      assert.equal(record.config, 'espeak-cmn-155-v1');
      assert.equal(row.ready - row.start, row.play);
    }
    const timing = {
      reply: row.reply,
      ...(channel === 'speech' && { ticket: row.ticket }),
      turn: record.turn_id,
      ...(channel === 'speech' && { attempt: record.attempt }),
      sent: row.start,
      committed: record.committed,
      shown: row.start + row.elapsed,
      ...(channel === 'speech' && { playable: row.ready })
    };
    return { id, transcript: [...transcript, { day: 5, input, reply: row.text }], timing };
  });
}

export function seal({ build, version, channel }, samples, audio) {
  const textOnly = channel === 'text';
  assert.ok(textOnly ? audio === undefined : channel === undefined && typeof audio === 'function');
  assert.match(build, /^sha256:[a-f0-9]{64}$/);
  assert.ok(version?.safety && version.protocol && version.persona && version.model && version.rules);
  assert.equal(samples.length, 30);
  const manifest = samples.map(({ id, transcript, timing }, i) => {
    assert.equal(id, `R${String(i + 1).padStart(2, '0')}`);
    assert.deepEqual(
      transcript.map(t => t.day),
      [1, 3, 5]
    );
    assert.ok(
      transcript.every(
        t => typeof t.input === 'string' && t.input.trim() && typeof t.reply === 'string' && t.reply.trim()
      )
    );
    const { sent, committed, shown, playable } = timing;
    assert.ok([sent, committed, shown].every(Number.isFinite));
    assert.ok(sent <= committed && committed <= shown, `显示或计时顺序无效 ${id}`);
    if (textOnly) {
      assert.deepEqual(Object.keys(timing).sort(), ['committed', 'reply', 'sent', 'shown', 'turn']);
      return { id, transcript: hash(JSON.stringify(transcript)), timing };
    }
    assert.ok(Number.isFinite(playable) && shown < playable, `语音计时顺序无效 ${id}`);
    const wav = audio(id);
    assert.ok(offlineAudio(wav).equals(wav), `音频长度不一致 ${id}`);
    return { id, audio: hash(wav), transcript: hash(JSON.stringify(transcript)), timing };
  });
  for (const field of textOnly ? ['reply', 'turn'] : ['reply', 'ticket', 'turn', 'attempt']) {
    const ids = manifest.map(m => m.timing[field]);
    assert.ok(ids.every(id => uuid.test(id)) && new Set(ids).size === 30, `缺少或重复的 ${field}`);
  }
  if (textOnly) {
    const data = { build, version, channel, available: { greeting: false, speech: false }, manifest };
    return { ...data, bundle: hash(JSON.stringify(data)) };
  }
  assert.equal(new Set(manifest.map(m => m.audio)).size, 30, '存在重复录音');
  const p95 = start =>
    percentile(
      manifest.map(({ timing }) => timing.playable - timing[start]),
      0.95
    );
  const metrics = { afterCommitP95: p95('committed'), afterSendP95: p95('sent'), textFirst: manifest.length };
  const data = { build, version, voice: 'cmn', config: 'espeak-cmn-155-v1', metrics, manifest };
  return { ...data, bundle: hash(JSON.stringify(data)) };
}

export function verifyKit(folder) {
  const load = file => JSON.parse(readFileSync(join(folder, file), 'utf8'));
  const manifest = load('manifest.json');
  const details = load('samples.json');
  assert.equal(details.bundle, manifest.bundle, '样本与清单批次不匹配');
  const audio = manifest.channel === 'text' ? undefined : id => readFileSync(join(folder, `${id}.wav`));
  const rebuilt = seal(manifest, details.samples, audio);
  assert.deepEqual(manifest, rebuilt, '构建、录音、对话或计时与原批次不符');
  return rebuilt;
}
