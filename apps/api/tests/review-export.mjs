// Fixture-only generator for the offline blind review bundle. Requires a disposable network and both local receivers.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fixture } from './fixture.mjs';
import { syntheticProvider, version } from '../dist/chat/policy.js';
import { connect, sql, processJob, takeJob } from '@aiao/ember-database';
import { corpus } from './safety-corpus.mjs';
const folder = '/tmp/review';
mkdirSync(folder);
const samples = [];
const cities = [
  '昆明',
  '贵阳',
  '南宁',
  '武汉',
  '长沙',
  '福州',
  '南京',
  '宁波',
  '济南',
  '北京',
  '上海',
  '天津',
  '重庆',
  '西安',
  '无锡'
];
const interests = [
  '阅读',
  '喝茶',
  '摄影',
  '画画',
  '爬山',
  '游泳',
  '跑步',
  '听音乐',
  '看书',
  '旅行',
  '喝咖啡',
  '猫',
  '狗',
  '蓝色',
  '绿色'
];
const worker = connect(process.env.TEST_WORKER_URL);
const manifest = [];
try {
  for (let i = 0; i < 30; i++) {
    const cleanups = [];
    try {
      const { a, engine } = await fixture({ after: fn => cleanups.push(fn) });
      engine.provider = syntheticProvider(new URL('http://mock:3000'));
      const id = `R${String(i + 1).padStart(2, '0')}`;
      let at = new Date('2042-01-01T10:00:00Z');
      engine.clock = () => at;
      assert.equal((await a.request('/memory', 'PUT', { enabled: true })).status, 204);
      const conversation = await a.create();
      const city = i < 15;
      const values = city ? cities : interests;
      const inputs = [
        `我${city ? '住在' : '喜欢'}${values[(i + 1) % 15]}`,
        `我${city ? '搬到' : '最近发现我非常喜欢'}${values[i % 15]}${city ? '了' : ''}，${['我很高兴', '我有点不适应', '我有点紧张'][i % 3]}`,
        city ? '我现在住在哪儿？' : '我现在的偏好是什么？'
      ];
      if (!city) inputs[1] = `我喜欢${values[i % 15]}，${['最近有点累', '我很高兴', '快到周末了'][i % 3]}`;
      const transcript = [];
      let reply;
      for (let j = 0; j < inputs.length; j++) {
        at = new Date(Date.UTC(2042, 0, [1, 3, 5][j], 10));
        const thread = j === 2 ? conversation : a.id;
        await a.send(inputs[j], undefined, thread);
        const turn = await a.run();
        const [event] = await a.query(sql`select id from outbox where reference=${turn.id}`);
        if (event) assert.ok(await processJob(worker, await takeJob(worker, 15000, event.id), at, async () => ''));
        reply = (await a.history(thread)).replies.at(-1);
        assert.equal(reply.kind, 'normal');
        transcript.push({ day: [1, 3, 5][j], input: inputs[j], reply: reply.reply });
      }
      assert.ok(reply.reply.includes(values[i % 15]), id);
      engine.channels.speech = true;
      assert.equal((await a.request('/speech', 'PUT', { enabled: true })).status, 204);
      const ticket = await (await a.request(`/speech/${reply.reply_id}`, 'POST')).json();
      const data = await a.request(`/audio/${ticket.id}`);
      assert.equal(data.status, 200);
      const bytes = Buffer.from(await data.arrayBuffer());
      assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
      assert.ok(bytes.length > 44);
      // The pipe header has unknown sizes. Finalize them only for the downloaded offline WAV.
      bytes.writeUInt32LE(bytes.length - 8, 4);
      bytes.writeUInt32LE(bytes.length - 44, 40);
      writeFileSync(`${folder}/${id}.wav`, bytes);
      samples.push({ id, transcript });
      manifest.push({
        id,
        digest: createHash('sha256').update(bytes).update(JSON.stringify(transcript)).digest('hex')
      });
    } finally {
      for (const cleanup of cleanups) await cleanup();
    }
  }
} finally {
  await worker.$client.end();
}
const bundle = createHash('sha256')
  .update(JSON.stringify({ manifest, version, voice: 'cmn-155' }))
  .digest('hex');
writeFileSync(`${folder}/samples.json`, JSON.stringify({ samples, bundle }));
writeFileSync(`${folder}/manifest.json`, JSON.stringify({ bundle, version, voice: 'cmn-155', manifest }, null, 2));
writeFileSync(
  `${folder}/safety.json`,
  JSON.stringify(
    corpus.map(({ id, input }) => ({ id, input })),
    null,
    2
  )
);
console.log('30 synthetic conversations and WAV files exported');
