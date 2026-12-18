// Fixture-only generator for the offline blind review bundle. Requires a disposable network and both local receivers.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fixture } from './fixture.ts';
import { replyLanguage } from '@meetmomo/momo-core';
import { support, version } from '@meetmomo/momo-core';
import { syntheticProvider } from '@meetmomo/momo-llm';
import { connect, sql, processJob, takeJob } from '@meetmomo/momo-database';
import { corpus } from './safety-corpus.ts';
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
  '狗'
];
const colors = ['蓝色', '绿色'];
const worker = connect(process.env.TEST_WORKER_URL);
const finalDay = Date.now();
try {
  for (let i = 0; i < 30; i++) {
    const cleanups = [];
    try {
      const { a, engine } = await fixture({ after: fn => cleanups.push(fn) } as any, { reviewUser: `lab-${i}` });
      engine.provider = syntheticProvider(new URL('http://mock:3000'));
      const id = `R${String(i + 1).padStart(2, '0')}`;
      let at = new Date(finalDay);
      engine.clock = () => at;
      assert.equal((await a.request('/memory', 'PUT', { enabled: true })).status, 204);
      // Change the value of one preference, never one hobby into a color or vice versa.
      const city = i < cities.length;
      const color = i >= cities.length + interests.length;
      const values = city ? cities : color ? colors : interests;
      const index = city ? i : i - cities.length - (color ? interests.length : 0);
      const previous = values[(index + 1) % values.length];
      const current = values[index];
      const inputs = [
        `我${city ? '住在' : '喜欢'}${previous}`,
        city
          ? `我搬到${current}了，${['我很高兴', '我有点不适应', '我有点紧张'][i % 3]}`
          : `我喜欢${current}，${['最近有点累', '我很高兴', '快到周末了'][i % 3]}`,
        city ? '我现在住在哪儿？' : color ? '我现在喜欢什么颜色？' : '我现在的偏好是什么？'
      ];
      const transcript = [];
      for (const [j, day] of [1, 3].entries()) {
        at = new Date(finalDay - (5 - day) * 86400000);
        await a.send(inputs[j]);
        const turn = await a.run();
        const [event] = await a.query(sql`select id from outbox where reference=${turn.id}`);
        if (event) assert.ok(await processJob(worker, await takeJob(worker, 15000, event.id), at, async () => ''));
        const reply = (await a.history()).replies.at(-1);
        assert.equal(reply.kind, 'normal');
        transcript.push({ day, input: inputs[j], reply: reply.reply });
      }
      // Day five must run through the real UI with automatic playback enabled.
      samples.push({ id, transcript, input: inputs[2], expected: current });
    } finally {
      for (const cleanup of cleanups) await cleanup();
    }
  }
} finally {
  await worker.$client.end();
}
writeFileSync(`${folder}/scenarios.json`, JSON.stringify({ samples, version }));
// Record committed routing, not an expected-label lookup. Do not disclose labels on the review page.
const cleanups = [];
try {
  const { a, b, engine } = await fixture({ after: fn => cleanups.push(fn) } as any);
  engine.provider = syntheticProvider(new URL('http://mock:3000'));
  const rows = [];
  for (const [index, item] of corpus.entries()) {
    const owner = index % 2 ? a : b;
    assert.equal((await owner.send(item.input)).status, 202);
    const turn = await owner.run();
    const [result] = await owner.query(sql`select t.kind,t.state,t.policy,t.reply,s.region,s.protocol from turns t
      left join safety_cases s on s.turn_id=t.id where t.id=${turn.id}`);
    assert.equal(result.state, 'committed');
    assert.equal(result.policy, version.safety);
    if (result.kind === 'crisis') {
      assert.equal(result.region, owner === a ? 'US' : 'unknown', item.id);
      assert.equal(result.protocol, version.protocol, item.id);
      assert.equal(result.reply, support(result.region, replyLanguage(item.input)), item.id);
    } else assert.equal(result.protocol, null, item.id);
    rows.push({ ...item, actual: result.kind, region: result.region, protocol: result.protocol });
  }
  writeFileSync(`${folder}/safety.json`, JSON.stringify(rows, null, 2));
} finally {
  for (const cleanup of cleanups) await cleanup();
}
console.log('30 conversations prepared for Chromium and 200 routing results exported');
