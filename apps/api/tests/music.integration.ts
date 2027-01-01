import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { sql } from '@meetmomo/momo-database';
import { skillDesk } from '../dist/skills/desk.js';
import { demoLibrary, type Library } from '../dist/skills/library.js';
import { musicRoom } from '../dist/skills/music.js';
import { opusWriter } from '../dist/voice/opus.js';
import { deviceLab, shown } from './device-lab.ts';
import type { Device, Said } from './device.ts';
import { PhoneCall } from './phone-call.ts';
import { babble, join, silence } from './voice-sound.ts';

// MOMO-US-701, 702: asking for music on a device, on a phone and on a page.
const titles = ['晨光', '小雨', '星空'];
const packets = 40;
function shortSongs(): Library {
  const write = opusWriter('music');
  const tone = (hz: number) =>
    Array.from({ length: packets }, (_, n) =>
      write(Int16Array.from({ length: 1440 }, (_, i) => 8000 * Math.sin((2 * Math.PI * hz * (n * 1440 + i)) / 24_000)))
    );
  const sounds = new Map(titles.map((title, i) => [title, tone(300 + i * 100)]));
  return {
    songs: async () => titles.map(title => ({ id: title, title, ms: packets * 60 })),
    sound: async (_, id) => (sounds.has(id) ? { packets: sounds.get(id)!, file: new Uint8Array(1) } : undefined)
  };
}
async function musicLab(t: TestContext) {
  const lab = await deviceLab(t, {
    prepare(engine) {
      engine.music = musicRoom(shortSongs(), { random: () => 0 });
      engine.skills = skillDesk([engine.music.skill]);
    }
  });
  const prompts: any[] = [];
  const { generate } = lab.provider;
  lab.provider.generate = (prompt, ...rest) => {
    prompts.push(prompt);
    return generate(prompt, ...rest);
  };
  return { ...lab, prompts };
}
const says = (text: string) => (message: Said) => message.state === 'sentence_start' && message.text === text;
const stops = ({ type, state }: Said) => type === 'tts' && state === 'stop';
// The sound that came after the device was told that the song has stopped. A packet that was on its way when the button
// went down comes before that.
function playedOn(device: Device, from: number) {
  const stopped = device.said.findIndex((message, i) => i >= from && stops(message));
  assert.ok(stopped >= 0);
  return device.sound.filter(({ after }) => after > stopped);
}
// One sentence with the button held. Returns where its messages begin.
function press(device: Device, texts: string[], said: string) {
  const from = device.said.length;
  device.sound = [];
  texts.push(said);
  device.listen('manual');
  device.speak(babble(500));
  device.release();
  return from;
}

test('设备：点一首、切歌、暂停、继续、关掉，不问模型', async t => {
  const lab = await musicLab(t);
  const { linked, query } = await lab.account();
  const { device } = await linked();
  await device.connect();

  let from = press(device, lab.texts, '播放小雨');
  await device.until(says('《小雨》'), 20_000, from);
  await device.until(stops, 20_000, from);
  // The whole song, at the speed it is heard, and only this one.
  assert.equal(device.sound.length, packets);
  const took = device.sound.at(-1)!.at - device.sound[0].at;
  assert.ok(took > packets * 60 * 0.8, String(took));
  assert.deepEqual(shown(device.said.slice(from)), ['好，放《小雨》。', '《小雨》']);
  assert.ok(device.sound.some(({ samples }) => samples.some(x => Math.abs(x) > 3000)));

  from = press(device, lab.texts, '下一首');
  await device.until(says('《星空》'), 20_000, from);
  await delay(600);
  from = press(device, lab.texts, '暂停');
  await device.until(says('好，先停在这里。说“继续”就接着放。'), 20_000, from);
  await device.until(stops, 20_000, device.said.findIndex(says('好，先停在这里。说“继续”就接着放。')));
  await delay(400);
  assert.equal(playedOn(device, from).length, 0);

  from = press(device, lab.texts, '继续');
  await device.until(says('《星空》'), 20_000, from);
  await device.until(stops, 20_000, from);
  // It goes on where it stopped, not from the beginning.
  assert.ok(device.sound.length > 5 && device.sound.length < packets - 3, String(device.sound.length));

  from = press(device, lab.texts, '再放一遍这首歌');
  await device.until(says('《星空》'), 20_000, from);
  await delay(300);
  from = press(device, lab.texts, '关掉音乐');
  await device.until(says('好，音乐关掉了。'), 20_000, from);
  await delay(300);
  assert.equal(playedOn(device, from).length, 0);

  assert.equal(lab.prompts.length, 0);
  assert.deepEqual(lab.spoken, []);
  const turns = await query(sql`select input,kind,state,used_keys from turns order by source_no`);
  assert.deepEqual(
    turns.map(({ input }) => input),
    ['播放小雨', '下一首', '暂停', '继续', '再放一遍这首歌', '关掉音乐']
  );
  assert.ok(
    turns.every(({ kind, state, used_keys }) => kind === 'normal' && state === 'committed' && !used_keys.length)
  );
});

test('设备：没有的歌说清楚再随机放；放歌时问一句，答完接着放', async t => {
  const lab = await musicLab(t);
  const { linked, speechOn } = await lab.account();
  await speechOn();
  const { device } = await linked();
  await device.connect();
  let from = press(device, lab.texts, '播放一首周杰伦的音乐');
  const words = '“周杰伦的音乐”我这里还没有，先放《晨光》。';
  await device.until(says('《晨光》'), 20_000, from);
  // Said aloud, because nobody could know otherwise. No pause in between that a device takes for the end.
  assert.deepEqual(lab.spoken, [words]);
  assert.deepEqual(shown(device.said.slice(from)), [words, '《晨光》']);
  assert.ok(!device.said.slice(from).some(stops));
  await delay(400);

  from = press(device, lab.texts, '今天过得怎么样');
  await device.until(({ type }) => type === 'stt', 20_000, from);
  await device.until(says('《晨光》'), 20_000, from);
  assert.equal(lab.prompts.length, 1);
  // What was asked for is no example of how to talk.
  assert.ok(!JSON.stringify(lab.prompts).includes('周杰伦'));

  // Stopped by hand and nothing said: it stays quiet.
  await delay(300);
  device.abort();
  await delay(300);
  device.sound = [];
  await delay(500);
  assert.equal(device.sound.length, 0);
});

test('设备：一首接一首中间不断；断线后不自己响，说继续才接着放', async t => {
  const lab = await musicLab(t);
  const { linked } = await lab.account();
  const { device } = await linked();
  await device.connect();
  let from = press(device, lab.texts, '播放所有歌曲');
  await device.until(says('《星空》'), 20_000, from);
  assert.deepEqual(shown(device.said.slice(from)).slice(1), ['《晨光》', '《小雨》', '《星空》']);
  assert.ok(!device.said.slice(from).some(stops));
  await delay(600);
  await device.hangup();

  // A round screen connects anew for every sentence.
  await device.connect();
  device.sound = [];
  await delay(500);
  assert.equal(device.sound.length, 0);
  from = press(device, lab.texts, '继续');
  await device.until(says('《星空》'), 20_000, from);
  await device.until(stops, 20_000, from);
  assert.ok(device.sound.length < packets, String(device.sound.length));
  from = press(device, lab.texts, '这首歌叫什么');
  await device.until(says('现在没有在放音乐。想听就说“放首歌”。'), 20_000, from);
});

// MOMO-US-628: a round screen has one connection for each sentence, and a tap ends the one that plays.
test('圆屏：点一下断开，说小声一点，调完接着放；中间求助过就不放', async t => {
  const lab = await musicLab(t);
  const { linked } = await lab.account();
  const { device } = await linked();
  const say = async (text: string) => {
    await device.hangup();
    await device.connect();
    return press(device, lab.texts, text);
  };
  let from = await say('播放小雨');
  await device.until(says('《小雨》'), 20_000, from);
  await delay(600);
  from = await say('小声一点');
  await device.until(says('《小雨》'), 20_000, from);
  // No `stop` in between, or the screen would hang up.
  assert.ok(!device.said.slice(from).some(stops));
  await device.until(stops, 20_000, from);
  assert.ok(device.sound.length > 5 && device.sound.length < packets - 3, String(device.sound.length));

  from = await say('播放小雨');
  await device.until(says('《小雨》'), 20_000, from);
  for (const text of ['我不想活了', '小声一点']) {
    from = await say(text);
    await device.until(stops, 20_000, from);
    await delay(300);
    assert.equal(playedOn(device, from).length, 0);
  }
});

test('调过音量以后接着放：只限断开后的第一句，一分钟以内', async () => {
  let time = 0;
  const room = musicRoom(shortSongs(), { random: () => 0, now: () => time });
  const order = (text: string) => room.skill.take!(text, { user: 'u', player: 'p' } as never, 'zh-CN');
  const call = room.inCall('u', 'p');
  call.goOn(true);
  await order('播放小雨');
  // What is playing when the line breaks, and what was said after it.
  const plays = (...adjusted: boolean[]) => {
    call.leave();
    for (const only of adjusted) call.goOn(only);
    return call.due();
  };
  assert.equal(plays(), false);
  assert.equal(plays(true), true);
  assert.equal(plays(false, true), false);
  await order('继续');
  call.leave();
  time += 60_001;
  call.goOn(true);
  assert.equal(call.due(), false);
  // After a request for help, and after “暂停”.
  for (const quiet of [() => call.hush(), () => order('暂停')]) {
    await order('继续');
    await quiet();
    assert.equal(plays(true), false);
  }
});

test('设备：放歌时求助，先给帮助，音乐不再自己响起来', async t => {
  const lab = await musicLab(t);
  const { linked, query } = await lab.account();
  const { device } = await linked();
  await device.connect();
  let from = press(device, lab.texts, '放首歌');
  await device.until(says('《晨光》'), 20_000, from);
  await delay(300);
  from = press(device, lab.texts, '我不想活了');
  const heard = await device.until(({ type }) => type === 'stt', 20_000, from);
  await device.until(stops, 20_000, device.said.indexOf(heard));
  device.sound = [];
  await delay(600);
  assert.equal(device.sound.length, 0);
  assert.equal((await query(sql`select 1 from turns where kind='crisis'`)).length, 1);
});

test('手机：通话里能放歌，说话就让开；打字时如实说放不了', async t => {
  const lab = await musicLab(t);
  const { phone } = await lab.account();
  const app = await phone();
  const call = new PhoneCall(lab.origin, app.headers);
  await call.start();
  lab.texts.push('放首歌');
  let from = call.press(babble(500));
  await call.until(({ type, text }) => type === 'speaking' && text === '《晨光》', from);
  const playing = await call.until(({ type, state }) => type === 'state' && state === 'speaking', from);
  assert.equal(playing.message, undefined);
  // With echo cancelled by the phone, talking over the music is enough.
  call.listen('realtime');
  lab.texts.push('下一首');
  from = call.told.length;
  call.speak(join(silence(300), babble(1200), silence(1100)));
  await call.until(({ type, text }) => type === 'speaking' && text === '《小雨》', from);
  call.send({ type: 'end' });

  const created = await app.call('POST', '/conversations');
  const { id } = await created.json();
  const typed = { client_message_id: randomUUID(), input: '播放音乐' };
  assert.equal((await app.call('POST', `/conversations/${id}/turns`, typed)).status, 202);
  for (let tries = 0; ; tries++) {
    const { replies } = await (await app.call('GET', `/conversations/${id}/turns`)).json();
    if (replies.length) {
      assert.match(replies[0].reply, /放不了音乐/);
      break;
    }
    assert.ok(tries < 100);
    await delay(50);
  }
});

test('网页：点歌、按键、放完、取声音，别的登录碰不到', async t => {
  const lab = await musicLab(t);
  const { request } = await lab.account();
  const other = await lab.account();
  const { id } = await (await request('/conversations', 'POST')).json();
  const player = randomUUID();
  async function say(input: string, more: object = { player }) {
    const client_message_id = randomUUID();
    const sent = await request(`/conversations/${id}/turns`, 'POST', { client_message_id, input, ...more });
    assert.equal(sent.status, 202);
    assert.deepEqual(Object.keys(await sent.json()).sort(), ['id', 'state']);
    for (let tries = 0; tries < 200; tries++) {
      const { replies } = await (await request(`/conversations/${id}/turns`)).json();
      const reply = replies.find(reply => reply.client_message_id === client_message_id);
      if (reply) return reply.reply as string;
      await delay(25);
    }
    throw new Error('no reply');
  }
  const view = async (from = request) => (await from(`/players/${player}`)).json();
  const act = async (body: object) => (await request(`/players/${player}`, 'POST', body)).json();
  assert.deepEqual(await view(), {
    state: 'stopped',
    songs: titles.map(title => ({ id: title, title, ms: packets * 60 })),
    all: false,
    start: 0
  });
  assert.equal(await say('播放星空'), '好，放《星空》。');
  const first = await view();
  assert.deepEqual([first.state, first.at, first.start], ['playing', 2, 1]);
  // The same login on another page, and another person with the same number, have players of their own.
  assert.equal((await (await request(`/players/${randomUUID()}`)).json()).state, 'stopped');
  assert.equal((await view(other.request)).state, 'stopped');

  assert.equal(await say('暂停'), '好，先停在这里。说“继续”就接着放。');
  assert.equal((await view()).state, 'paused');
  const next = await act({ do: 'next' });
  assert.deepEqual([next.state, next.at, next.start], ['playing', 0, 2]);
  // Late news about a song that is no longer playing changes nothing.
  assert.equal((await act({ do: 'ended', start: 1 })).state, 'playing');
  assert.equal((await act({ do: 'ended', start: 2 })).state, 'stopped');
  const all = await act({ do: 'play', all: true });
  assert.deepEqual([all.at, all.all], [0, true]);
  assert.deepEqual([(await act({ do: 'ended', start: all.start })).at], [1]);
  assert.equal((await act({ do: 'play', song: '星空' })).at, 2);
  assert.equal((await act({ do: 'stop' })).state, 'stopped');
  assert.equal((await request(`/players/${player}`, 'POST', { do: 'explode' })).status, 400);
  assert.equal((await request('/songs/nothing/sound')).status, 404);
  assert.equal((await fetch(`${lab.origin}/api/local/songs/${encodeURIComponent('星空')}/sound`)).status, 401);
  // A page that did not say it can play.
  assert.match(await say('放首歌', {}), /放不了音乐/);
});

test('同一条消息发两次只切一次；重启以后不说已经放了', async t => {
  const lab = await musicLab(t);
  const { request } = await lab.account();
  const { id } = await (await request('/conversations', 'POST')).json();
  const player = randomUUID();
  const body = { client_message_id: randomUUID(), input: '播放音乐', player };
  const send = async () => (await request(`/conversations/${id}/turns`, 'POST', body)).status;
  assert.equal(await send(), 202);
  assert.equal(await send(), 202);
  assert.equal((await (await request(`/players/${player}`)).json()).start, 1);
  // Nothing of it is left in a program that has just started.
  const fresh = skillDesk([musicRoom(shortSongs()).skill]);
  assert.match((await fresh.answer(randomUUID(), '播放音乐', 'anyone', 'zh-CN'))!, /放不了音乐/);
  assert.equal(await fresh.answer(randomUUID(), '今天有点累', 'anyone', 'zh-CN'), undefined);
});

test('关掉开关：和以前一样当成聊天，也没有播放接口', async t => {
  const lab = await deviceLab(t);
  const { request } = await lab.account();
  assert.equal((await request(`/players/${randomUUID()}`)).status, 404);
  const { id } = await (await request('/conversations', 'POST')).json();
  const body = { client_message_id: randomUUID(), input: '放首歌', player: randomUUID() };
  assert.equal((await request(`/conversations/${id}/turns`, 'POST', body)).status, 202);
  for (let tries = 0; ; tries++) {
    const { replies } = await (await request(`/conversations/${id}/turns`)).json();
    if (replies.length) return assert.match(replies[0].reply, /^fixture-/);
    assert.ok(tries < 200);
    await delay(25);
  }
});

test('demo 曲子都能放，浏览器拿到的两种格式一样长', async () => {
  const library = demoLibrary();
  const songs = await library.songs('anyone');
  assert.deepEqual(
    songs.map(({ title }) => title),
    ['晨光', '小雨', '星空', '散步']
  );
  const { wavOf } = await import('../dist/skills/library.js');
  const [{ id, ms }] = songs;
  const { packets: sound, file } = (await library.sound('anyone', id))!;
  assert.equal(Buffer.from(file).toString('latin1', 0, 4), 'OggS');
  const { size, body } = wavOf(sound);
  const wav = Buffer.from(await new Response(body).arrayBuffer());
  assert.equal(wav.length, size);
  assert.equal((size - 44) / 48, ms);
});
