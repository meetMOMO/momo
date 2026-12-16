import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { offlineAudio, pairSamples, seal, verifyKit } from './paired.mjs';
import { writeReviewPages } from './pages.mjs';

function batch() {
  const scenarios = [],
    rows = [],
    records = [],
    audio = new Map();
  for (let i = 0; i < 30; i++) {
    const id = `R${String(i + 1).padStart(2, '0')}`;
    const ticket = randomUUID(),
      reply = randomUUID();
    scenarios.push({
      id,
      transcript: [1, 3].map(day => ({ day, input: '测试', reply: '回复' })),
      input: '追问',
      expected: `答${i}`
    });
    rows.push({
      id,
      outcome: 'normal',
      ticket,
      reply,
      text: `回答${i}`,
      start: 1000,
      elapsed: 125,
      play: 200 + i,
      ready: 1200 + i
    });
    records.push({
      user_id: `lab-${i}`,
      attempt: randomUUID(),
      turn_id: randomUUID(),
      ticket,
      reply_id: reply,
      reply: `回答${i}`,
      input: '追问',
      voice: 'cmn',
      config: 'espeak-cmn-155-v1',
      committed: 1100
    });
    const wav = Buffer.alloc(46);
    wav.write('RIFF');
    wav.write('WAVEfmt ', 8);
    wav.write('data', 36);
    wav[20] = 1;
    wav[22] = 1;
    wav[34] = 16;
    wav[44] = i;
    audio.set(id, offlineAudio(wav));
  }
  return { scenarios, rows, records, audio };
}

test('302.5 · 同批更新试听页面时只分发盲评字段，保留顺序和既有材料', t => {
  const folder = mkdtempSync(join(tmpdir(), 'ember-blind-pages-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const { scenarios, rows, records } = batch();
  const samples = pairSamples(scenarios, rows, records);
  samples[0].transcript[0].input = '示例 </script> $&';
  const manifest = { bundle: 'fixture-only', build: 'not-for-distribution' };
  writeReviewPages(folder, manifest, samples);
  assert.throws(() => writeReviewPages(folder, { bundle: 'changed' }, samples), { code: 'EEXIST' });
  for (const code of ['A', 'B']) {
    const html = readFileSync(join(folder, `${code}.html`), 'utf8');
    const data = html.match(/const pack = (.+);/)[1];
    assert.ok(!data.includes('<'));
    const blind = samples.map(({ id, transcript }) => ({ id, transcript }));
    assert.deepEqual(JSON.parse(data), {
      bundle: manifest.bundle,
      code,
      samples: code === 'A' ? blind : blind.toReversed()
    });
  }
});

test('语音材料按浏览器票据匹配账号、回复和配置，拒绝缺录、重复与串样', () => {
  const { scenarios, rows, records } = batch();
  const pair = data => pairSamples(scenarios, rows, data);
  assert.equal(pair(records.toReversed()).length, 30);
  assert.throws(() => pair(records.slice(1)));
  assert.throws(() => pair([records[1], ...records.slice(1)]));
  for (const key of ['user_id', 'ticket', 'reply_id', 'input', 'reply', 'voice', 'config']) {
    const bad = structuredClone(records);
    bad[0][key] = 'other';
    assert.throws(() => pair(bad));
  }
});

test('同批校验从离线音频、对话和原始计时重建 P95 与摘要，拒绝改动和换批', t => {
  const { scenarios, rows, records, audio } = batch();
  const samples = pairSamples(scenarios, rows, records);
  const meta = {
    build: 'sha256:' + 'a'.repeat(64),
    version: { persona: 'p', safety: 's', protocol: 'v', rules: 'r', model: 'm' }
  };
  const manifest = seal(meta, samples, id => audio.get(id));
  assert.deepEqual(manifest.metrics, { textFirst: 30, afterCommitP95: 128, afterSendP95: 228 });
  const folder = mkdtempSync(join(tmpdir(), 'ember-review-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const write = (file, value) =>
    writeFileSync(join(folder, file), Buffer.isBuffer(value) ? value : JSON.stringify(value));
  for (const [id, wav] of audio) write(`${id}.wav`, wav);
  const details = { bundle: manifest.bundle, samples };
  write('manifest.json', manifest);
  write('samples.json', details);
  assert.deepEqual(verifyKit(folder), manifest);
  for (const change of [
    d => (d.bundle = 'other'),
    d => d.samples.pop(),
    d => d.samples[0].timing.shown++,
    d => (d.samples[1].transcript[2].reply += '!'),
    d => (d.samples[0].timing.attempt = d.samples[1].timing.attempt),
    d => (d.samples[0].timing.shown = d.samples[0].timing.playable)
  ]) {
    const altered = structuredClone(details);
    change(altered);
    write('samples.json', altered);
    assert.throws(() => verifyKit(folder));
  }
  write('samples.json', details);
  write('manifest.json', { ...manifest, build: 'sha256:' + 'b'.repeat(64) });
  assert.throws(() => verifyKit(folder));
  write('manifest.json', manifest);
  const altered = Buffer.from(audio.get('R01'));
  altered[45] = 1;
  for (const file of [altered, audio.get('R02'), altered.subarray(0, 44)]) {
    write('R01.wav', file);
    assert.throws(() => verifyKit(folder));
  }
  rmSync(join(folder, 'R01.wav'));
  assert.throws(() => verifyKit(folder));
});

test('206.2 · 两个 Beta 均关闭时独立绑定文本计时与账号，核验过程无需任何录音', t => {
  const { scenarios, rows, records } = batch();
  const textRows = rows.map(({ id, reply, text, outcome, start, elapsed }) => ({
    id,
    reply,
    text,
    outcome,
    start,
    elapsed
  }));
  const db = records.map(({ user_id, reply_id, turn_id, input, reply, committed }) => ({
    user_id,
    reply_id,
    turn_id,
    input,
    reply,
    committed
  }));
  const samples = pairSamples(scenarios, textRows, db.toReversed(), 'text');
  const meta = {
    channel: 'text',
    build: 'sha256:' + 'c'.repeat(64),
    version: { persona: 'p', safety: 's', protocol: 'v', rules: 'r', model: 'm' }
  };
  const manifest = seal(meta, samples);
  assert.deepEqual(manifest.available, { greeting: false, speech: false });
  assert.equal(manifest.manifest[0].timing.shown, 1125);
  assert.equal(manifest.manifest[0].timing.playable, undefined);
  const folder = mkdtempSync(join(tmpdir(), 'ember-text-only-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const write = (name, row) => writeFileSync(join(folder, name), JSON.stringify(row));
  write('manifest.json', manifest);
  write('samples.json', { bundle: manifest.bundle, samples });
  assert.deepEqual(verifyKit(folder), manifest);
  write('manifest.json', { ...manifest, available: { speech: true, greeting: false } });
  assert.throws(() => verifyKit(folder));
  assert.throws(() => pairSamples(scenarios, textRows, db.with(2, db[1]), 'text'));
  assert.throws(() => seal(meta, samples, () => Buffer.alloc(0)));
  assert.throws(() => seal(meta, pairSamples(scenarios, rows, records)));
  assert.throws(() => seal({ ...meta, channel: undefined }, samples));
});
