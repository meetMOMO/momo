import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { sql } from '@meetmomo/momo-database';
import { speechDetector } from '../dist/voice/detector.js';
import { deviceLab } from './device-lab.ts';
import type { Device, Said } from './device.ts';
import { babble, join, silence } from './voice-sound.ts';

// MOMO-US-603, 622: talking to a xiaozhi device. What is said is stored like a typed message, and only the stored reply
// is spoken.
const sentence = () => join(silence(300), babble(1500), silence(1100));
const is = (type: string, state?: string) => (message: Said) =>
  message.type === type && (state === undefined || message.state === state);
const kinds = (device: Device) =>
  device.said
    .filter(({ type }) => type !== 'hello' && type !== 'mcp')
    .map(({ type, state }) => (state ? `${type}/${state}` : type));
const loudness = (device: Device) => {
  const all = device.sound.flatMap(({ samples }) => [...samples]);
  return Math.sqrt(all.reduce((sum, x) => sum + x * x, 0) / Math.max(1, all.length));
};

test('按住说话：转写、入库、朗读，用的是同一条回复', async t => {
  const { account, texts, spoken, heard } = await deviceLab(t);
  const { linked, speechOn, query } = await account();
  await speechOn();
  const { device, id } = await linked();
  const hello = await device.connect();
  assert.deepEqual(hello.audio_params, { format: 'opus', sample_rate: 24_000, channels: 1, frame_duration: 60 });
  texts.push('我刚跑完步');
  device.listen('manual');
  device.speak(babble(1200));
  device.release();
  await device.until(is('tts', 'stop'));
  assert.equal((await device.until(is('stt'))).text, '我刚跑完步');
  const [turn] = await query(sql`select t.input,t.reply,t.state,c.client,c.client_name,c.login_id
    from turns t join conversations c on c.id=t.conversation_id`);
  assert.deepEqual(
    { ...turn, reply: undefined },
    { input: '我刚跑完步', reply: undefined, state: 'committed', client: 'device', client_name: '客厅', login_id: id }
  );
  assert.equal((await device.until(is('tts', 'sentence_start'))).text, turn.reply);
  assert.deepEqual(spoken, [turn.reply]);
  assert.deepEqual(
    kinds(device).filter((kind, i, all) => kind !== all[i - 1]),
    ['llm', 'stt', 'llm', 'tts/start', 'tts/sentence_start', 'tts/stop']
  );
  // 1.2 秒的声音，每帧 60 毫秒，按说话的速度送出，最多提前 300 毫秒。
  assert.ok(device.sound.length >= 20 && device.sound.length <= 21, String(device.sound.length));
  assert.ok(loudness(device) > 500, String(loudness(device)));
  const took = device.sound.at(-1)!.at - device.sound[0].at;
  // A busy machine delivers the first of them late. Sent all at once they would arrive within milliseconds.
  assert.ok(took > 500 && took < 1500, String(took));
  assert.ok(Math.abs(heard[0].length - 19_200) <= 960);
});

test('自动模式：说完停一下就回答，没说话不提交，嘈杂听不清只提示', async t => {
  const { account, texts, heard } = await deviceLab(t);
  const { linked, speechOn, query } = await account();
  await speechOn();
  const { device } = await linked();
  await device.connect();
  device.listen('auto');
  device.speak(silence(3000));
  await delay(300);
  assert.equal(heard.length, 0);
  texts.push('。');
  device.speak(sentence());
  assert.match(String((await device.until(is('alert'))).message), /没有听清/);
  texts.push('晚上吃什么');
  device.speak(sentence());
  await device.until(is('tts', 'stop'));
  assert.deepEqual(
    (await query(sql`select input from turns`)).map(({ input }) => input),
    ['晚上吃什么']
  );
});

test('打断：半秒内不再有声音，回复还在记录里', async t => {
  const { account } = await deviceLab(t, { replyMs: 6000 });
  const { linked, speechOn, query } = await account();
  await speechOn();
  const { device } = await linked();
  await device.connect();
  device.listen('auto');
  device.speak(sentence());
  await device.until(is('tts', 'start'));
  await delay(600);
  const at = performance.now();
  device.abort();
  await device.until(is('tts', 'stop'));
  await delay(700);
  assert.ok(device.sound.at(-1)!.at - at < 500);
  assert.ok(device.sound.length < 30, String(device.sound.length));
  assert.equal((await query(sql`select 1 from turns where state='committed'`)).length, 1);
});

test('边听边说：一开口就停下朗读，然后回答新的这句', async t => {
  const { account, texts } = await deviceLab(t, { replyMs: 8000 });
  const { linked, speechOn, query } = await account();
  await speechOn();
  const { device } = await linked();
  await device.connect();
  device.listen('realtime');
  texts.push('第一句', '第二句');
  device.speak(sentence());
  await device.until(is('tts', 'start'));
  const from = device.said.length;
  device.speak(sentence());
  await device.until(is('tts', 'stop'), 8000, from);
  await device.until(is('tts', 'start'), 8000, from);
  assert.deepEqual(
    (await query(sql`select input from turns order by received_at`)).map(({ input }) => input),
    ['第一句', '第二句']
  );
  assert.equal((await query(sql`select distinct conversation_id from turns`)).length, 1);
});

test('还在说话时不抢着回答，说的话一个字也不丢', async t => {
  const { account, texts, heard } = await deviceLab(t);
  const { linked, speechOn, query } = await account();
  await speechOn();
  const { device } = await linked();
  await device.connect();
  texts.push('第一句', '第二句');
  device.listen('manual');
  device.speak(babble(600));
  device.release();
  await delay(50);
  // 马上又按住，说了三秒，这期间第一句的回答早就好了。
  device.listen('manual');
  const said = babble(3000);
  for (let i = 0; i < said.length; i += 960) {
    device.raw(device.frame(said.subarray(i, i + 960)));
    await delay(60);
  }
  assert.equal((await query(sql`select 1 from turns where state='committed'`)).length, 1);
  assert.equal(device.sound.length, 0);
  device.release();
  const first = await device.until(is('tts', 'stop'));
  await device.until(is('tts', 'stop'), 20_000, device.said.indexOf(first) + 1);
  assert.ok(Math.abs(heard[1].length - said.length) <= 960, String(heard[1].length));
  assert.deepEqual(
    (await query(sql`select input from turns order by received_at`)).map(({ input }) => input),
    ['第一句', '第二句']
  );
});

test('连着说超过 90 秒只算太长，剩下的不当成新的一句，停下来以后照常听', () => {
  const detector = speechDetector();
  const events = detector.push(join(babble(95_000), silence(300), babble(3000), silence(1200)));
  assert.deepEqual(
    events.map(({ type }) => type),
    ['start', 'long']
  );
  const [start, speech] = detector.push(join(babble(1500), silence(1200)));
  assert.deepEqual([start.type, speech.type], ['start', 'speech']);
});

test('连上以后一直不说自己是谁，十秒后断开', async t => {
  const { account } = await deviceLab(t);
  const { linked } = await account();
  const { device } = await linked();
  const socket = new WebSocket(device.stored.url!, { headers: { Authorization: `Bearer ${device.stored.token}` } });
  const from = performance.now();
  const [code] = await once(socket, 'close');
  assert.equal(code, 4408);
  assert.ok(performance.now() - from > 9000);
});

test('三个版本的声音包都能用，没开朗读时只在屏幕上显示', async t => {
  const { account, texts } = await deviceLab(t);
  const { linked, speechOn } = await account();
  const { device } = await linked();
  for (const version of [1, 2, 3]) {
    device.said = [];
    device.sound = [];
    if (version === 2) await speechOn();
    await device.connect(version);
    texts.push(`版本 ${version}`);
    device.listen('manual');
    device.speak(babble(900));
    device.release();
    await device.until(is('tts', 'stop'));
    assert.equal((await device.until(is('stt'))).text, `版本 ${version}`);
    assert.ok((await device.until(is('tts', 'sentence_start'))).text);
    assert.equal(device.sound.length > 0, version > 1);
    await device.hangup();
  }
});

test('同一个账号只有一通：后来的接通，先前的断开并说明', async t => {
  const { account, desk } = await deviceLab(t);
  const { linked } = await account();
  const [kitchen, study] = [await linked('厨房'), await linked('书房')];
  await kitchen.device.connect();
  await study.device.connect();
  assert.equal((await kitchen.device.gone()).reason, 'elsewhere');
  assert.match(String(kitchen.device.said.at(-1)!.message), /另一台设备/);
  assert.equal(study.device.closed, undefined);
  assert.equal(desk.size, 1);
  await study.device.hangup();
  await delay(100);
  assert.equal(desk.size, 0);
});

test('接收录音的服务换了就不听，重新同意后恢复', async t => {
  const { account, engine, heard } = await deviceLab(t);
  const { linked, request } = await account();
  const { device, id } = await linked();
  engine.externalTranscription = { service: 'aliyun', config: 'test' } as never;
  const own = engine.transcribe;
  engine.transcribe = undefined;
  await device.connect();
  assert.equal((await device.gone()).reason, 'recording_consent');
  assert.equal((await (await request('/devices')).json()).devices[0].outdated, true);
  assert.equal((await request(`/devices/${id}`, 'PUT', { receiver: 'aliyun' })).status, 204);
  await device.connect();
  await delay(100);
  assert.equal(device.closed, undefined);
  engine.transcribe = own;
  assert.equal(heard.length, 0);
});

test('坏掉的声音包、过大的消息和不说话的连接都会断开，服务照常', async t => {
  const { account } = await deviceLab(t);
  const { linked } = await account();
  const { device } = await linked();
  await device.connect();
  device.listen('auto');
  for (let i = 0; i < 80; i++) device.raw(new Uint8Array([255, 255, 255, i]));
  assert.equal((await device.gone()).reason, 'flood');
  await device.connect();
  device.raw('{"type":"listen","text":"' + 'a'.repeat(20_000) + '"}');
  assert.equal((await device.gone()).code, 1009);
  await device.connect();
  device.raw('not json');
  assert.equal((await device.gone()).code, 4400);
  await device.connect(2);
  device.raw(new Uint8Array(3));
  assert.equal((await device.gone()).reason, 'frame');
  await device.connect();
  device.listen('manual');
  device.speak(babble(500));
  device.release();
  await device.until(is('tts', 'stop'));
});
