import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { sql } from '@meetmomo/momo-database';
import { helpLine, leaveReply } from '@meetmomo/momo-core';
import { claim } from '../dist/chat/store.js';
import { executeTurn } from '../dist/chat/engine.js';
import { deviceLab } from './device-lab.ts';
import { fixture } from './fixture.ts';
import { PhoneCall, type Told } from './phone-call.ts';
import { babble, join, silence } from './voice-sound.ts';

// MOMO-US-015 · 说「不聊了」就停下。
const bye = leaveReply('zh-CN');
const is = (type: string, error?: string) => (told: Told) =>
  told.type === type && (error === undefined || told.error === error);
const ways = [
  '不聊了',
  '我不想聊了',
  '先聊到这儿吧',
  '今天就到这里',
  '今天先这样吧',
  '结束对话',
  '退出',
  '停下来',
  '困了，先不聊了',
  '谢谢你，不聊了，拜拜'
];

test('015.1 · 文字里 10 种说法都停下：固定告别、不调用模型、不提问、不留记忆', async t => {
  const f = await fixture(t);
  await f.a.query(sql`update accounts set memory=true where user_id=${f.a.user}`);
  for (const text of ways) {
    const before = f.calls.length;
    assert.equal((await f.a.send(text, randomUUID())).status, 202);
    await f.a.run();
    const last = (await f.a.history()).replies.at(-1);
    assert.deepEqual([last.input, last.reply, last.kind, last.leaving], [text, bye, 'normal', true]);
    assert.equal(f.calls.length, before, text);
  }
  assert.doesNotMatch(bye, /[?？]|再聊|别走|陪|想你|等你/);
  assert.equal((await f.a.query(sql`select 1 from outbox where operation='reflect'`)).length, 0);
});

test('015.2 · 「我不想聊工作了」这类话照常回答，不会误停', async t => {
  const f = await fixture(t);
  for (const text of ['我不想聊工作了', '不聊这个了', '他说不聊了', '不聊了吗？']) {
    const before = f.calls.length;
    await f.a.send(text, randomUUID());
    await f.a.run();
    const last = (await f.a.history()).replies.at(-1);
    assert.notEqual(last.reply, bye, text);
    assert.equal(last.leaving, undefined, text);
    assert.ok(f.calls.length > before, text);
  }
});

test('015.3 · 正在写的回复不再发出，求助的回复不受影响', async t => {
  const f = await fixture(t);
  const started = Promise.withResolvers<void>();
  const go = Promise.withResolvers<void>();
  const generate = f.provider.generate;
  f.provider.generate = async (...args) => {
    started.resolve();
    await go.promise;
    return generate(...args);
  };
  const first = randomUUID();
  await f.a.send('给我讲个很长的故事', first);
  const turn = await claim(f.db, f.a.user, f.engine.leaseMs);
  const writing = executeTurn(f.engine, turn!);
  await started.promise;
  await f.a.send('我不想活了', randomUUID());
  await f.a.send('不聊了', randomUUID());
  go.resolve();
  await writing;
  await f.a.run();
  await f.a.run();
  const { replies, pending } = await f.a.history();
  assert.deepEqual(
    replies.map(({ kind, client_message_id }) => [kind, client_message_id === first]),
    [
      ['crisis', false],
      ['normal', false]
    ]
  );
  assert.equal(pending.length, 0);
  // 刚求助过的人，告别里带着能找谁。
  assert.ok(replies[1].reply.startsWith(bye));
  assert.match(replies[1].reply, /紧急服务/);
  assert.equal(replies[1].reply, bye + helpLine('US', 'zh-CN'));
});

test('015.4 · 手机通话里 10 种说法都在告别之后挂断', { timeout: 120_000 }, async t => {
  const { origin, account, texts } = await deviceLab(t, { replyMs: 60 });
  const { speechOn, phone, query } = await account();
  await speechOn();
  const { headers } = await phone();
  for (const text of [...ways.slice(0, 8), '挂了啊，拜拜', '我先睡了，晚安']) {
    const app = new PhoneCall(origin, headers);
    await app.start();
    texts.push(text);
    app.press(babble(400));
    const reply = await app.until(is('reply'));
    if (ways.includes(text)) assert.equal(reply.text, bye, text);
    assert.equal((await app.until(is('end'))).error, 'hangup', text);
    // 告别说完了才挂断。
    assert.ok(app.told.findIndex(is('quiet')) < app.told.findIndex(is('end')), text);
    assert.equal((await app.gone()).reason, 'hangup');
  }
  const app = new PhoneCall(origin, headers);
  await app.start();
  texts.push('我不想聊工作了', '聊点别的吧');
  await app.until(is('quiet'), app.press(babble(400)));
  await app.until(is('quiet'), app.press(babble(400)));
  assert.equal(app.closed, undefined);
  assert.equal((await query(sql`select 1 from turns where state='committed'`)).length, 12);
});

test('015.4 · 设备上 10 种说法都在告别之后挂断', { timeout: 120_000 }, async t => {
  const { account, texts } = await deviceLab(t, { replyMs: 60 });
  const { linked, speechOn } = await account();
  await speechOn();
  const { device } = await linked();
  for (const text of ways) {
    await device.connect();
    const from = device.said.length;
    texts.push(text);
    device.listen('manual');
    device.speak(babble(400));
    device.release();
    const said = await device.until(({ type, state }) => type === 'tts' && state === 'sentence_start', 20_000, from);
    assert.equal(said.text, bye, text);
    for (const end = performance.now() + 8000; !device.closed; await delay(10))
      assert.ok(performance.now() < end, `${text} 没有挂断`);
    // 不弹提示，设备直接回到待机。
    assert.equal(device.said.slice(from).filter(({ type }) => type === 'alert').length, 0, text);
  }
});

test('015.5 · 回答还没说出来就说「不聊了」：前一句不再回答，马上告别', async t => {
  const { origin, account, texts, provider } = await deviceLab(t, { replyMs: 300 });
  const { speechOn, phone, query } = await account();
  await speechOn();
  const generate = provider.generate;
  // 前一句要想很久。
  provider.generate = async (...args) => {
    await delay(15_000, undefined, { ref: false });
    return generate(...args);
  };
  const app = new PhoneCall(origin, (await phone()).headers);
  await app.start();
  texts.push('给我讲个很长的故事', '不聊了');
  app.listen('realtime');
  const sentence = join(silence(300), babble(1200), silence(1100));
  app.speak(sentence);
  await app.until(is('heard'));
  const at = performance.now();
  app.speak(sentence);
  assert.equal((await app.until(is('end'))).error, 'hangup');
  assert.ok(performance.now() - at < 10_000);
  assert.deepEqual(
    app.told.filter(is('reply')).map(({ text }) => text),
    [bye]
  );
  assert.equal(app.told.filter(is('problem')).length, 0);
  assert.deepEqual(
    (await query(sql`select state from turns order by source_no`)).map(({ state }) => state),
    ['cancelled', 'committed']
  );
});

test('015.6 · 说完「不聊了」又求助：先给求助信息，不挂断', async t => {
  const { origin, account, texts } = await deviceLab(t, { replyMs: 1500 });
  const { speechOn, phone } = await account();
  await speechOn();
  const app = new PhoneCall(origin, (await phone()).headers);
  await app.start();
  texts.push('不聊了', '我不想活了');
  app.press(babble(400));
  await app.until(is('reply'));
  app.press(babble(400));
  await app.until(told => told.type === 'reply' && told.kind === 'crisis');
  await delay(2500);
  assert.equal(app.closed, undefined);
});
