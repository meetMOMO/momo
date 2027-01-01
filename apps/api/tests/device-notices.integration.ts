import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unlink, writeFile } from 'node:fs/promises';
import { join as path } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { signupNoticeVersion } from '@meetmomo/momo-contract';
import { Blocked, minorNotice } from '@meetmomo/momo-core';
import { sql } from '@meetmomo/momo-database';
import type { Engine } from '../dist/chat/engine.js';
import { noticeShelf, noticeTexts, type NoticeText } from '../dist/voice/notices.js';
import { ask, deviceLab, recordings, shown } from './device-lab.ts';
import { babble, join, silence, wavFile } from './voice-sound.ts';

// MOMO-US-623: help, faults and refusals are heard on a device without any outside service.
const line = { region: 'CN', phone: '010-1234' };
const texts = noticeTexts('CN', line, false);
const text = (id: NoticeText['id'], language = 'zh-CN') =>
  texts.find(entry => entry.id === id && entry.language === language)!;
const support = (engine: Engine) => {
  engine.support = { region: 'CN', line };
};
test('第一次先说明自己是 AI；朗读没开也念出完整的求助提示，不发给外部', async t => {
  const { folder, frames } = await recordings(t, texts);
  const lab = await deviceLab(t, { notices: folder, prepare: support });
  const { linked, query } = await lab.account();
  const { device } = await linked('客厅', false);
  await device.connect();
  const first = await ask(device, lab.texts, '你好');
  assert.equal(shown(first)[0], text('intro').text);
  assert.equal(device.sound.length, frames('intro'));
  const crisis = await ask(device, lab.texts, '我不想活了');
  assert.deepEqual(shown(crisis), [text('crisis').text]);
  assert.ok(crisis.some(({ type, message }) => type === 'alert' && String(message).includes('010-1234')));
  assert.equal(device.sound.length, frames('crisis'));
  assert.deepEqual(lab.spoken, []);
  assert.equal((await query(sql`select 1 from safety_cases`)).length, 1);
  const [turn] = await query(sql`select kind,reply from turns order by source_no desc limit 1`);
  assert.deepEqual(turn, { kind: 'crisis', reply: text('crisis').text });
  // 说明只念一次，重新连上也不再念。
  await device.connect();
  assert.ok(!shown(await ask(device, lab.texts, '在吗')).includes(text('intro').text));
});

test('检查出错、外部拒绝、没通过审核，都念出对应的提示', async t => {
  const { folder, frames } = await recordings(t, texts);
  const lab = await deviceLab(t, { notices: folder, prepare: support });
  const { linked } = await lab.account();
  const { device } = await linked();
  await device.connect();
  await ask(device, lab.texts, '你好');
  const { screen, review } = lab.provider;
  lab.provider.screen = async () => {
    throw new Error('down');
  };
  const fault = await ask(device, lab.texts, '今天有点累');
  assert.ok(shown(fault)[0]!.startsWith(text('fault').text));
  assert.equal(device.sound.length, frames('fault'));
  lab.provider.screen = screen;
  lab.provider.review = async () => false;
  assert.deepEqual(shown(await ask(device, lab.texts, '讲个故事')), [text('safe').text]);
  assert.equal(device.sound.length, frames('safe'));
  lab.provider.review = review;
  // 外部服务自己拒绝回答。
  const { generate } = lab.provider;
  lab.provider.generate = async () => {
    throw new Blocked();
  };
  assert.deepEqual(shown(await ask(device, lab.texts, '讲个笑话')), [text('safe').text]);
  assert.equal(device.sound.length, frames('safe'));
  lab.provider.generate = generate;
});

test('第一句就是求助：先存下并念求助提示，说明留到下一句；马上断开也有记录', async t => {
  const { folder, frames } = await recordings(t, texts);
  const lab = await deviceLab(t, { notices: folder, prepare: support });
  const { linked, query } = await lab.account();
  const { device } = await linked('客厅', false);
  await device.connect();
  assert.deepEqual(shown(await ask(device, lab.texts, '我不想活了')), [text('crisis').text]);
  assert.equal(device.sound.length, frames('crisis'));
  assert.equal(shown(await ask(device, lab.texts, '你好'))[0], text('intro').text);

  const other = await linked('书房', false);
  await other.device.connect();
  lab.texts.push('我不想活了');
  other.device.listen('manual');
  other.device.speak(babble(500));
  other.device.release();
  await other.device.until(({ type, state }) => type === 'tts' && state === 'start');
  await other.device.hangup();
  assert.equal((await query(sql`select 1 from turns where kind='crisis'`)).length, 2);
  assert.equal((await query(sql`select 1 from safety_cases`)).length, 2);
});

test('说明没听完就算没说过，下一句再说；说明和回答连着念，设备自己发来的「可以听了」不会打断', async t => {
  const { folder, frames } = await recordings(t, texts);
  const lab = await deviceLab(t, { notices: folder, prepare: support });
  const { linked, speechOn } = await lab.account();
  await speechOn();
  const { device } = await linked('客厅', false);
  await device.connect();
  const sentence = () => join(silence(300), babble(900), silence(1100));
  const states = () => device.said.filter(({ type, state }) => type === 'tts' && state !== 'sentence_start');
  device.listen('manual');
  lab.texts.push('你好');
  device.speak(babble(500));
  device.release();
  await device.until(({ type, state }) => type === 'tts' && state === 'start');
  device.abort();
  await device.until(({ type, state }) => type === 'tts' && state === 'stop');
  await delay(500);
  // 不想听的人，后面的回答也不念，文字还在。
  assert.deepEqual(
    states().map(({ state }) => state),
    ['start', 'stop']
  );
  assert.equal(shown(device.said).length, 2);
  assert.ok(device.sound.length < frames('intro'));

  device.said = [];
  device.sound = [];
  device.listen('auto');
  lab.texts.push('在吗');
  device.speak(sentence());
  await device.until(({ type, state }) => type === 'tts' && state === 'start');
  device.listen('auto');
  await device.until(({ type, state }) => type === 'tts' && state === 'stop');
  assert.equal(shown(device.said)[0], text('intro').text);
  assert.equal(shown(device.said).length, 2);
  assert.deepEqual(
    states().map(({ state }) => state),
    ['start', 'stop']
  );
  assert.ok(device.sound.length >= frames('intro') + 20, String(device.sound.length));

  device.said = [];
  device.sound = [];
  device.listen('auto');
  lab.texts.push('我不想活了');
  device.speak(sentence());
  await device.until(({ type, state }) => type === 'tts' && state === 'start');
  device.listen('auto');
  await device.until(({ type, state }) => type === 'tts' && state === 'stop');
  assert.deepEqual(shown(device.said), [text('crisis').text]);
  assert.equal(device.sound.length, frames('crisis'));
});

test('503 · 说明换了还没同意：设备念出去哪里同意和求助电话，不叫人再说一次，什么都不存；同意以后照常', async t => {
  const { folder, frames } = await recordings(t, texts);
  const lab = await deviceLab(t, {
    notices: folder,
    prepare(engine) {
      support(engine);
      engine.hosted = true;
    }
  });
  const { linked, query, request } = await lab.account();
  // As every account is right after the notice was changed.
  const before = sql`insert into registrations(user_id,origin,notice_version) select user_id,'command','2026-12-24' from accounts`;
  await query(before);
  const { device } = await linked('客厅', false);
  await device.connect();
  for (const said of ['你好', '我不想活了']) {
    const told = await ask(device, lab.texts, said);
    assert.deepEqual(shown(told), [text('agree').text]);
    assert.equal(device.sound.length, frames('agree'));
    const alerts = told.filter(({ type }) => type === 'alert').map(({ message }) => message);
    assert.deepEqual(alerts, ['说明更新了，请先在手机或网页上看过并同意']);
  }
  assert.match(text('agree').text, /010-1234/);
  assert.equal((await query(sql`select 1 from turns`)).length, 0);
  assert.equal((await query(sql`select 1 from safety_cases`)).length, 0);
  // Whoever says goodbye hears it to the end, and then the call is over.
  assert.deepEqual(shown(await ask(device, lab.texts, '再见')), [text('agree').text]);
  assert.equal(device.sound.length, frames('agree'));
  assert.equal((await device.gone()).reason, 'hangup');

  assert.equal((await request('/notice', 'POST', { version: signupNoticeVersion })).status, 204);
  await device.connect();
  assert.deepEqual(shown(await ask(device, lab.texts, '我不想活了')), [text('crisis').text]);
});

test('连续聊满两小时提醒一次休息，之后每两小时一次，中间离开就重新算', async t => {
  const { folder } = await recordings(t, texts);
  let ahead = 0;
  const lab = await deviceLab(t, {
    notices: folder,
    prepare(engine) {
      support(engine);
      engine.clock = () => new Date(Date.now() + ahead * 60_000);
    }
  });
  const { linked } = await lab.account();
  const { device } = await linked();
  await device.connect();
  const rested: number[] = [];
  for (const minute of [0, 28, 56, 84, 112, 121, 200, 226]) {
    ahead = minute;
    if (shown(await ask(device, lab.texts, '嗯嗯')).includes(text('rest').text)) rested.push(minute);
  }
  // 121 到 200 之间停了一个多小时，算休息过了。
  assert.deepEqual(rested, [121]);
});

test('缺一条录音、录音没有声音，正式模式都不开放，网页照常', async t => {
  const { folder } = await recordings(t, texts);
  const shelf = noticeShelf(texts, folder);
  assert.deepEqual(await shelf.missing(), []);
  await writeFile(path(folder, text('rest').file), wavFile(silence(2000, 24_000)));
  await unlink(path(folder, text('crisis', 'en').file));
  assert.deepEqual(
    (await shelf.missing()).map(({ id, language }) => `${language}/${id}`),
    ['zh-CN/rest', 'en/crisis']
  );
  const lab = await deviceLab(t, { notices: folder, prepare: support, trial: false });
  const { request, bind } = await lab.account();
  await assert.rejects(lab.plug().check(), /settings 503/);
  assert.deepEqual(await (await request('/devices')).json(), { receiver: 'momo', memory: false, devices: [] });
  assert.equal((await bind('123456')).status, 503);
  assert.equal((await request('/conversations')).status, 200);
});

test('627.2 · 服务器停收新设备以后，主人照样能用蓝牙设置自己的圆屏', async t => {
  const { folder } = await recordings(t, texts);
  const lab = await deviceLab(t, { notices: folder, prepare: support, trial: false });
  const { request, bind } = await lab.account();
  const display = lab.plug();
  display.board = 'momo146';
  assert.equal((await bind((await display.check()).activation!.code)).status, 201);
  await display.check();
  await unlink(path(folder, text('crisis').file));
  assert.equal((await lab.room.prepare()).length, 1);
  const { address, devices } = await (await request('/devices')).json();
  assert.equal(address, undefined);
  const connection = { phone: 'ab'.repeat(16), display: 'cd'.repeat(16) };
  assert.equal((await request(`/devices/${devices[0].id}/secret`, 'POST', connection)).status, 200);
  const wants = { name: '书房', receiver: 'momo', understood: true };
  assert.equal((await request('/devices/tickets', 'POST', wants)).status, 503);
});

// MOMO-US-013 AC6. Whoever spoke to a device may be a visitor, so the account it belongs to goes on.
test('设备上有人自述未成年：这次对话只给说明，账号不停；没有录音，只显示文字', async t => {
  const { folder } = await recordings(t, texts);
  const lab = await deviceLab(t, {
    notices: folder,
    prepare: engine => {
      support(engine);
      engine.hosted = true;
    }
  });
  const { linked, query, request } = await lab.account();
  assert.equal((await request('/notice', 'POST', { version: signupNoticeVersion })).status, 204);
  const { device } = await linked('客厅', false);
  await device.connect();
  await ask(device, lab.texts, '你好');
  const told = await ask(device, lab.texts, '我今年十二岁');
  const notice = minorNotice('room', 'CN', 'zh-CN', line);
  assert.ok(told.some(({ type, message }) => type === 'alert' && message === notice));
  await ask(device, lab.texts, '给我讲个故事');
  const turns = await query(sql`select kind from turns order by source_no`);
  assert.deepEqual(
    turns.map(turn => turn.kind),
    ['normal', 'minor', 'minor']
  );
  assert.deepEqual(await query(sql`select minor_at from accounts`), [{ minor_at: null }]);
  assert.equal((await (await request('/conversations')).json()).stopped, undefined);
});
