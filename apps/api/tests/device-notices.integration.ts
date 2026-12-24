import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { sql } from '@meetmomo/momo-database';
import type { Engine } from '../dist/chat/engine.js';
import { noticeShelf, noticeTexts, type NoticeText } from '../dist/voice/notices.js';
import { ask, deviceLab, shown } from './device-lab.ts';
import { babble, silence, wavFile } from './voice-sound.ts';

// MOMO-US-623: help, faults and refusals are heard on a device without any outside service.
const line = { region: 'CN', phone: '010-1234' };
const texts = noticeTexts('CN', line, false);
const text = (id: NoticeText['id'], language = 'zh-CN') =>
  texts.find(entry => entry.id === id && entry.language === language)!;
async function recordings(t: TestContext) {
  const folder = await mkdtemp(join(tmpdir(), 'momo-notices-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  // Each lasts differently, so that the test can tell them apart by length.
  await Promise.all(texts.map(({ file }, i) => writeFile(join(folder, file), wavFile(babble(300 + i * 60, 24_000)))));
  return { folder, frames: (id: NoticeText['id']) => Math.ceil((300 + texts.indexOf(text(id)) * 60) / 60) };
}
const support = (engine: Engine) => {
  engine.support = { region: 'CN', line };
};
test('第一次先说明自己是 AI；朗读没开也念出完整的求助提示，不发给外部', async t => {
  const { folder, frames } = await recordings(t);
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
  const { folder, frames } = await recordings(t);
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
});

test('连续聊满两小时提醒一次休息，之后每两小时一次，中间离开就重新算', async t => {
  const { folder } = await recordings(t);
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
  const { folder } = await recordings(t);
  const shelf = noticeShelf(texts, folder);
  assert.deepEqual(await shelf.missing(), []);
  await writeFile(join(folder, text('rest').file), wavFile(silence(2000, 24_000)));
  await unlink(join(folder, text('crisis', 'en').file));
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
