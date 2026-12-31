// MOMO-US-021 AC7, first half: does the real service hear the mood that a sentence was read with? Invented sentences and
// made-up voices only. It pays for every request, so the number is fixed, and a second run with the same folder only does
// the sentences that failed.
//   node scripts/voice-mood-trial.mjs [folder for the recordings and the result]
// The address and the key are MOMO_ASR_BASE_URL and MOMO_ASR_API_KEY in .env, or the BAILIAN_TTS_ pair.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { parseEnv } from 'node:util';
import { voiceMoods } from '../packages/contract/dist/index.js';
import { localReply } from '../packages/core/dist/index.js';
import { chatTranscription } from '../packages/llm/dist/index.js';
import { root } from './workspace.mjs';

const file = join(root, '.env');
const settings = { ...(existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {}), ...process.env };
// Reading aloud and recognising are one account there, so either pair of names will do.
const [address, apiKey] = settings.MOMO_ASR_API_KEY
  ? [settings.MOMO_ASR_BASE_URL, settings.MOMO_ASR_API_KEY]
  : [settings.BAILIAN_TTS_BASE_URL, settings.BAILIAN_TTS_API_KEY];
if (!address || !apiKey) {
  console.error('先在 .env 里填 MOMO_ASR_BASE_URL 和 MOMO_ASR_API_KEY，和服务器上用的一样。');
  process.exit(1);
}
const target = new URL(address).origin;
const baseUrl = `${target}/compatible-mode/v1`;
const model = settings.MOMO_ASR_MODEL || 'qwen3-asr-flash';
const folder = process.argv[2];
if (folder) mkdirSync(folder, { recursive: true });

// None of the words says how anybody feels. The first is under a second.
const sentences = ['没事。', '我到家了，东西都放好了。', '今天就先这样吧，我还有点事情要去处理一下。'];
const voices = { 女: 'longanlingxin_v3.1', 男: 'longze_v3.1' };
const manners = {
  neutral: '用平静的语气，像平常说话一样说。',
  happy: '用非常开心、带着笑意的语气说。',
  sad: '用非常难过、低落、快要哭出来的语气说。',
  angry: '用非常生气、压着火的语气说。',
  fearful: '用非常害怕、声音发抖的语气说。',
  disgusted: '用非常厌恶、嫌弃的语气说。',
  surprised: '用非常惊讶、不敢相信的语气说。'
};
const hearing = chatTranscription({ baseUrl, apiKey, model });
const limit = () => AbortSignal.timeout(30_000);

async function read(text, voice, instruction) {
  const response = await fetch(`${target}/api/v1/services/audio/tts/SpeechSynthesizer`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    redirect: 'error',
    signal: limit(),
    body: JSON.stringify({
      model: 'qwen-audio-3.1-tts-flash',
      input: { text, voice, format: 'wav', sample_rate: 16000, instruction }
    })
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`朗读 ${response.status} ${body.code ?? ''}`);
  const url = new URL(body.output?.audio?.url);
  // The key does not go along, and nothing is fetched from anywhere else.
  if (url.origin !== target) {
    if (!url.hostname.endsWith('.aliyuncs.com')) throw new Error('朗读给的地址不是阿里云的');
    url.protocol = 'https:';
  }
  const audio = await fetch(url, { redirect: 'error', signal: limit() });
  if (!audio.ok) throw new Error(`取声音 ${audio.status}`);
  return Buffer.from(await audio.arrayBuffer());
}
// 16-bit sound in one channel to the 32-bit samples that the page sends.
function samplesOf(wav) {
  if (wav.toString('latin1', 0, 4) !== 'RIFF') throw new Error('不是 WAV');
  let at = 12;
  while (at + 8 <= wav.length) {
    const [name, size] = [wav.toString('latin1', at, at + 4), wav.readUInt32LE(at + 4)];
    if (name === 'fmt ') {
      const rate = wav.readUInt32LE(at + 12);
      if (rate !== 16_000 || wav.readUInt16LE(at + 10) !== 1 || wav.readUInt16LE(at + 22) !== 16)
        throw new Error(`声音格式不对，采样率 ${rate}`);
    }
    if (name === 'data') {
      const end = Math.min(wav.length, at + 8 + size);
      return Float32Array.from({ length: (end - at - 8) >> 1 }, (_, i) => wav.readInt16LE(at + 8 + i * 2) / 32768);
    }
    at += 8 + size + (size % 2);
  }
  throw new Error('WAV 里没有声音');
}

const cases = Object.entries(manners).flatMap(([asked, instruction]) =>
  Object.entries(voices).flatMap(([who, voice]) =>
    sentences.map((text, i) => ({ asked, instruction, who, voice, text, i }))
  )
);
const record = folder && join(folder, 'result.json');
const kept = record && existsSync(record) ? JSON.parse(readFileSync(record, 'utf8')).filter(({ error }) => !error) : [];
const results = [...kept];
const left = cases.filter(
  ({ asked, who, text }) => !kept.some(done => done.asked === asked && done.who === who && done.text === text)
);
let next = 0;
let broken;
// Two at a time. With four the service refused a sixth of the sentences for coming too fast.
await Promise.all(
  Array.from({ length: 2 }, async () => {
    while (next < left.length && !broken) {
      const { asked, instruction, who, voice, text, i } = left[next++];
      const result = { asked, who, text };
      try {
        const file = folder && join(folder, `${asked}-${who}-${i + 1}.wav`);
        let started = performance.now();
        let wav = file && existsSync(file) ? readFileSync(file) : undefined;
        for (let tries = 0; !wav; tries++) {
          try {
            wav = await read(text, voice, instruction);
          } catch (error) {
            // Refused before anything was made, so it was not charged.
            if (!error.message.startsWith('朗读 429') || tries === 3) throw error;
            await wait(5000);
            started = performance.now();
          }
        }
        result.readMs = Math.round(performance.now() - started);
        if (file) writeFileSync(file, wav);
        const samples = samplesOf(wav);
        result.seconds = Number((samples.length / 16_000).toFixed(1));
        started = performance.now();
        const heard = await hearing.transcribe(new Uint8Array(samples.buffer), limit());
        result.hearMs = Math.round(performance.now() - started);
        if (heard.outcome !== 'success') throw new Error(`识别 ${heard.outcome}`);
        Object.assign(result, { said: heard.text, mood: heard.mood ?? '没有给' });
        result.tone = localReply(heard.text, 'warm', [], heard.mood).tone;
      } catch (error) {
        result.error = error.message;
        // A wrong key or address fails the same way every time.
        if (!results.some(done => !done.error) && results.length >= 3) broken = true;
      }
      results.push(result);
    }
  })
);

if (record) writeFileSync(record, JSON.stringify(results, null, 2));
const good = results.filter(({ error }) => !error);
console.log(`做完 ${results.length}/${cases.length} 句，出错 ${results.length - good.length} 句。`);
for (const reason of new Set(results.flatMap(({ error }) => error ?? []))) console.log(`  出错：${reason}`);
if (!good.length) process.exit(1);
console.log('\n要求的语气 → 听出的情绪');
for (const asked of voiceMoods) {
  const heard = Object.entries(
    Object.groupBy(
      good.filter(done => done.asked === asked),
      ({ mood }) => mood
    )
  );
  console.log(`  ${asked}: ${heard.map(([mood, found]) => `${mood} ${found.length}`).join('，')}`);
}
const hits = found => `${found.filter(({ asked, mood }) => asked === mood).length}/${found.length}`;
console.log(`\n一致 ${hits(good)}，其中最短那句 ${hits(good.filter(({ text }) => text === sentences[0]))}`);
const low = ['sad', 'angry', 'fearful', 'disgusted'];
const calm = ['neutral', 'happy', 'surprised'];
const share = (moods, matches) => {
  const found = good.filter(({ asked }) => moods.includes(asked));
  return `${found.filter(matches).length}/${found.length}`;
};
console.log(`低落、生气、害怕、厌恶时语气变温和 ${share(low, ({ tone }) => tone === 'gentle')}`);
console.log(`愉快时变轻快 ${share(['happy'], ({ tone }) => tone === 'bright')}`);
// Missing a mood leaves the reply as it was. These two would make it worse.
console.log(
  `听反：没有不高兴却变温和 ${share(calm, ({ tone }) => tone === 'gentle')}，不高兴却变轻快 ${share(low, ({ tone }) => tone === 'bright')}`
);
const middle = (values, sorted = values.toSorted((a, b) => a - b)) => sorted[sorted.length >> 1];
const times = good.flatMap(({ hearMs }) => hearMs ?? []);
if (times.length)
  console.log(`识别用时中位 ${middle(times)} 毫秒，最长 ${Math.max(...times)} 毫秒，共 ${times.length} 句`);
const bare = text => text.replace(/[\p{P}\s]/gu, '');
for (const { text, said } of good) if (bare(text) !== bare(said)) console.log(`文字听错：${text} → ${said}`);
