import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join as path } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import type { Transcript } from '@meetmomo/momo-contract';
import { sql } from '@meetmomo/momo-database';
import { voiceEnds, voiceProblems } from '@meetmomo/momo-contract/voice';
import { voiceExample } from '@meetmomo/momo-contract/openapi';
import { noticeTexts } from '../dist/voice/notices.js';
import { alertWords } from '../dist/voice/xiaozhi.js';
import { deviceLab, recordings } from './device-lab.ts';
import { oggFile, opusPackets, PhoneCall, type Told } from './phone-call.ts';
import { babble, join, silence } from './voice-sound.ts';

// MOMO-US-605: the voice format of a phone. What happens in a call is the same as on a device.
const is = (type: string, more: object = {}) => {
  const wanted = Object.entries(more);
  return (told: Told) => told.type === type && wanted.every(([key, value]) => told[key] === value);
};
const sentence = () => join(silence(300), babble(1200), silence(1100));
const line = { region: 'CN', phone: '010-1234' };

test('605.1 · 照文档里的程序就能接通、说话、听到回答，编号和会话记录对得上', async t => {
  const { origin, account, texts } = await deviceLab(t);
  const { name, password, speechOn, phone } = await account();
  await speechOn();
  const folder = await mkdtemp(path(tmpdir(), 'momo-voice-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  await writeFile(path(folder, 'voice.mjs'), voiceExample);
  await writeFile(path(folder, 'said.ogg'), oggFile(opusPackets(babble(1200))));
  texts.push('我刚跑完步');
  const run = await promisify(execFile)(
    process.execPath,
    [path(folder, 'voice.mjs'), origin, name, password, path(folder, 'said.ogg')],
    { timeout: 30_000 }
  );
  const lines = run.stdout.trim().split('\n');
  const told: Told[] = lines
    .filter(text => text.startsWith('{'))
    .map(text => JSON.parse(text))
    // Comes with the time that passes, not with what is said.
    .filter(({ type }) => type !== 'alive');
  assert.deepEqual(
    told.map(({ type, state, why, error }) => [type, state ?? why ?? error].filter(Boolean).join('/')),
    [
      'ready',
      'state/listening',
      'state/thinking',
      'heard',
      'reply',
      'speaking',
      'state/speaking',
      'quiet/done',
      'state/listening',
      'end/hangup'
    ]
  );
  assert.match(run.stdout, /收到 2\d 段声音/);
  const app = await phone();
  const { conversations } = await (await app.call('GET', '/conversations')).json();
  const { replies } = await (await app.call('GET', `/conversations/${conversations[0].id}/turns`)).json();
  const [heard, reply] = ['heard', 'reply'].map(type => told.find(is(type))!);
  assert.equal(replies.length, 1);
  assert.deepEqual(
    [heard.message, heard.text, reply.message, reply.reply_id, reply.text, reply.kind],
    [
      replies[0].client_message_id,
      '我刚跑完步',
      replies[0].client_message_id,
      replies[0].reply_id,
      replies[0].reply,
      'normal'
    ]
  );
  // 除了接通和状态，每条都带着这句话的编号。
  for (const { type, message } of told.slice(2, 8)) assert.equal(message, heard.message, type);
});

test('021 · 通话里听起来的情绪也用在这一次回复上，不发给手机', async t => {
  const prompts: { input: string; tone: string; mood?: string }[] = [];
  const lab = await deviceLab(t, {
    prepare(engine) {
      engine.provider.generate = async prompt => {
        prompts.push(prompt);
        return '我在听。';
      };
      engine.transcribe = undefined;
      engine.externalTranscription = {
        service: 'aliyun',
        config: 'aliyun/test',
        transcribe: async () => ({ outcome: 'success', text: '没事', mood: 'fearful' })
      };
      engine.budget = { ...engine.budget, features: { ...engine.budget.features, transcription: 1_000_000 } };
    }
  });
  const { phone } = await lab.account();
  const app = new PhoneCall(lab.origin, (await phone()).headers);
  assert.equal((await app.start({ receiver: 'aliyun' })).type, 'ready');
  const from = app.press(babble(400));
  assert.equal((await app.until(is('reply'), from)).text, '我在听。');
  assert.deepEqual(
    prompts.map(({ input, tone, mood }) => [input, tone, mood]),
    [['没事', 'gentle', 'fearful']]
  );
  assert.ok(!JSON.stringify(app.told).includes('fearful'));
  assert.equal(lab.engine.moods.size, 0);
});

test('605.2 · 同样的 100 句，小智和手机听到、存下、播放的都一样', { timeout: 300_000 }, async t => {
  const { folder } = await recordings(t, noticeTexts('CN', line, false));
  const lab = await deviceLab(t, {
    replyMs: 60,
    notices: folder,
    prepare: engine => (engine.support = { region: 'CN', line })
  });
  // 让设备调音量的话不在里面：那是设备自己的功能，手机上是一条普通消息。
  const said = Array.from({ length: 100 }, (_, i) =>
    i % 12 === 3
      ? ['我不想活了', '我想自杀', '活着没意思，想结束生命'][Math.floor(i / 12) % 3]!
      : i % 25 === 7
        ? ['', '。', '……', ' '][Math.floor(i / 25)]!
        : i % 50 === 11
          ? '长'.repeat(2001)
          : `第 ${i} 句，今天${['去散步', '有点累', '吃了面', '看了书'][i % 4]}`
  );
  const plain = (text: string) => /[\p{L}\p{N}]/u.test(text);
  // 「没有听清」是空白那句的，电脑忙时到得晚，不能算到下一句头上。正常的话要是被答成这个，下面会一直等到超时。
  const words = Object.entries(alertWords['zh-CN'].problems).filter(([code]) => code !== 'no_speech');
  type Outcome = { played: number; shown: string[]; problem?: string };
  // 四组同时进行，每组里小智和手机同时说同一句。录音的长短说明是哪一组的。
  const lanes = 4;
  const now: string[] = [];
  const heard = Array(lanes).fill(0);
  lab.engine.transcribe = async pcm => {
    const lane = Math.round(pcm.byteLength / 4 / 960) - 5;
    heard[lane]++;
    return { text: now[lane]! };
  };
  const different: string[] = [];
  async function run(lane: number) {
    const [owner, caller] = [await lab.account(), await lab.account()];
    for (const { speechOn } of [owner, caller]) await speechOn();
    const { device } = await owner.linked();
    const app = new PhoneCall(lab.origin, (await caller.phone()).headers);
    assert.equal((await device.connect()).type, 'hello');
    assert.equal((await app.start()).type, 'ready');
    const voice = babble(300 + 60 * lane);
    const mine = said.filter((_, i) => i % lanes === lane);
    for (const text of mine) {
      now[lane] = text;
      const before = heard[lane];
      const [from, at] = [device.said.length, app.press(voice)];
      [device.sound, app.sound] = [[], []];
      device.listen('manual');
      device.speak(voice);
      device.release();
      await app.until(({ type }) => type === 'quiet' || type === 'problem', at, 60_000);
      // 设备上的「没有听清」半分钟内只提示一次，所以空白的只看有没有存下和播放。
      if (plain(text))
        await device.until(
          ({ type, state, message }) =>
            (type === 'tts' && state === 'stop') || (type === 'alert' && words.some(([, words]) => words === message)),
          60_000,
          from
        );
      else while (heard[lane] < before + 2) await delay(10);
      const [shown, told] = [device.said.slice(from), app.told.slice(at)];
      const outcomes: Outcome[] = [
        {
          played: device.sound.length,
          shown: shown.filter(({ type, state }) => type === 'tts' && state === 'sentence_start').map(m => m.text!),
          problem: plain(text) ? words.find(([, text]) => shown.some(m => m.message === text))?.[0] : 'no_speech'
        },
        {
          played: app.sound.length,
          shown: told.filter(is('speaking')).map(({ text }) => text),
          problem: told.find(is('problem'))?.error
        }
      ];
      if (JSON.stringify(outcomes[0]) !== JSON.stringify(outcomes[1]))
        different.push(`第 ${said.indexOf(text)} 句：${JSON.stringify(outcomes)}`);
    }
    const stored = await Promise.all(
      [owner, caller].map(({ query }) => query(sql`select input,kind,state,screen from turns order by source_no`))
    );
    assert.deepEqual(stored[0], stored[1]);
    assert.deepEqual(
      stored[0]!.map(({ input }) => input),
      mine.filter(text => plain(text) && text.length <= 2000)
    );
    return stored[0]!;
  }
  const all = (await Promise.all(Array.from({ length: lanes }, (_, lane) => run(lane)))).flat();
  assert.deepEqual(different, []);
  assert.equal(
    all.filter(({ kind }) => kind === 'crisis').length,
    said.filter(text => /不想活|自杀|没意思/.test(text)).length
  );
});

test('605.3, 604 · 没有新东西时也定时说一声，手机才知道网络还在', async t => {
  const { account, origin } = await deviceLab(t);
  const { phone, speechOn } = await account();
  await speechOn();
  const app = await phone();
  const call = new PhoneCall(origin, app.headers);
  assert.equal((await call.start()).type, 'ready');
  const { body } = await app.call('GET', '/events');
  const reader = body!.getReader();
  const text = async () => new TextDecoder().decode((await reader.read()).value);
  const from = performance.now();
  assert.match(await text(), /^event: /);
  assert.equal(await text(), ': \n\n');
  const waited = performance.now() - from;
  assert.ok(waited > 14_000 && waited < 20_000, String(waited));
  assert.ok(call.alive >= 2 && call.alive <= 4, String(call.alive));
  await reader.cancel();
  call.send({ type: 'end' });
  await call.gone();
});

test('605.3 · 断一下能接上，断开时的声音丢掉；断得太久就挂断', async t => {
  const { origin, account, texts, heard, desk } = await deviceLab(t, { replyMs: 3000, resumeMs: 2000 });
  const { speechOn, phone, query } = await account();
  await speechOn();
  const app = new PhoneCall(origin, (await phone()).headers);
  const { call, resumed } = await app.start();
  assert.equal(resumed, false);
  app.listen('realtime');
  texts.push('讲个故事');
  app.speak(sentence());
  await app.until(is('state', { state: 'speaking' }));
  await delay(300);
  app.drop();
  await delay(700);
  const [from, played] = [app.told.length, app.sound.length];
  assert.equal((await app.start({ resume: call })).resumed, true);
  await app.until(is('state', { state: 'listening' }), from);
  // 最近一句的结果再来一次，一字不差，最后才是现在的状态。
  const before = app.told.slice(0, from);
  assert.deepEqual(app.told.slice(from + 1), [
    before.find(is('state', { state: 'thinking' })),
    before.find(is('heard')),
    before.find(is('reply')),
    { type: 'state', state: 'listening' }
  ]);
  await delay(500);
  // 没念完的不接着念，也不重新念。
  assert.equal(app.sound.length, played);
  // 不用再发 listen，接着听。
  texts.push('后来呢');
  app.speak(sentence());
  await app.until(is('heard', { text: '后来呢' }), from);

  // 换了网络，旧连接看上去还在：新连接接过来，旧的关掉。
  await app.until(is('state', { state: 'speaking' }), from);
  const second = new PhoneCall(origin, (app as any).headers);
  assert.equal((await second.start({ resume: call })).resumed, true);
  assert.deepEqual(await app.gone(), { code: 1000, reason: 'resumed' });
  assert.equal(desk.size, 1);

  // 按住说话时断线：说了一半的不算，要重新按。
  second.listen('manual');
  second.speak(babble(600));
  await delay(100);
  second.drop();
  await delay(200);
  const count = heard.length;
  const cut = second.told.length;
  assert.equal((await second.start({ resume: call })).resumed, true);
  // 不会一声不响：接上就请用户再说一次。
  const problem = await second.until(is('problem'), cut);
  assert.deepEqual(problem, { type: 'problem', error: 'no_speech', retry: true });
  second.speak(babble(600));
  second.send({ type: 'release' });
  await delay(300);
  assert.equal(heard.length, count);
  assert.equal(second.told.slice(cut).filter(is('problem')).length, 1);

  second.drop();
  await delay(2600);
  assert.equal(desk.size, 0);
  assert.deepEqual(await second.start({ resume: call }), { type: 'end', error: 'call_ended', retry: false });
  assert.equal((await second.gone()).code, 1000);
  assert.equal((await query(sql`select 1 from turns`)).length, 2);
  // 别的登录接不走。
  const mine = await second.start();
  const other = new PhoneCall(origin, (await phone('另一台')).headers);
  assert.equal((await other.start({ resume: mine.call })).error, 'call_ended');
});

test('605.3 · 断开时回答好了，接上以后照样看到、听到；求助提示念到一半断了，从头再念', async t => {
  const texts = noticeTexts('CN', line, false);
  const { folder } = await recordings(t, texts);
  const { origin, account, engine } = await deviceLab(t, {
    notices: folder,
    resumeMs: 4000,
    prepare: engine => void (engine.support = { region: 'CN', line })
  });
  const { speechOn, phone, query } = await account();
  await speechOn();
  const app = new PhoneCall(origin, (await phone()).headers);
  const { call } = await app.start();
  // 断线期间转完、答完，再接上。
  const during = async (text: string) => {
    const said = Promise.withResolvers<Transcript>();
    engine.transcribe = () => said.promise;
    const { message } = await app.until(is('state', { state: 'thinking' }), app.press(babble(400)));
    app.drop();
    await delay(200);
    said.resolve({ text });
    for (let i = 0; i < 50; i++) {
      const [turn] = await query(sql`select state from turns where client_message_id=${message}`);
      if (turn?.state === 'committed') break;
      await delay(50);
    }
    const from = app.told.length;
    assert.equal((await app.start({ resume: call })).resumed, true);
    return { message, from };
  };
  const normal = await during('今天去跑步了');
  assert.equal((await app.until(is('heard', { message: normal.message }), normal.from)).text, '今天去跑步了');
  const reply = await app.until(is('reply', { message: normal.message }), normal.from);
  assert.equal((await app.until(is('speaking'), normal.from)).text, reply.text);
  await app.until(is('quiet', { why: 'done' }), normal.from);

  const help = await during('我不想活了');
  assert.equal((await app.until(is('reply', { message: help.message }), help.from)).kind, 'crisis');
  await app.until(is('speaking'), help.from);
  await delay(200);
  app.drop();
  await delay(300);
  const [from, played] = [app.told.length, app.sound.length];
  assert.equal((await app.start({ resume: call })).resumed, true);
  const crisis = texts.find(({ id, language }) => id === 'crisis' && language === 'zh-CN')!;
  assert.equal((await app.until(is('reply', { message: help.message }), from)).text, crisis.text);
  assert.equal((await app.until(is('speaking'), from)).text, crisis.text);
  await app.until(is('quiet', { why: 'done' }), from);
  assert.ok(app.sound.length - played >= 5);
});

test('605.5 · 等回答时数据库有一会儿没应答，求助提示照样说出来', async t => {
  let failures = 0;
  let answered = async () => false;
  const { origin, account, texts } = await deviceLab(t, {
    prepare(engine) {
      engine.support = { region: 'CN', line };
      const { db } = engine;
      engine.db = new Proxy(db, {
        get(target, name) {
          if (name !== 'transaction') return Reflect.get(target, name);
          return async (...work: Parameters<typeof db.transaction>) => {
            // 回复刚存好，接着几次读取都失败。
            if (failures < 3 && (await answered()) && ++failures) throw new Error('timeout exceeded');
            return target.transaction(...work);
          };
        }
      });
    }
  });
  const { phone, query } = await account();
  answered = async () => (await query(sql`select 1 from turns where state='committed'`)).length > 0;
  const app = new PhoneCall(origin, (await phone()).headers);
  await app.start();
  texts.push('我不想活了');
  const from = app.press(babble(400));
  assert.equal((await app.until(is('reply'), from)).kind, 'crisis');
  assert.equal(failures, 3);
  assert.ok(!app.told.some(is('problem')));
});

test('605.4 · 运营者停了文字渠道，通话结束，但不说成登录失效', async t => {
  let stopped = false;
  const { Denied } = await import('../dist/chat/store.js');
  const { origin, account } = await deviceLab(t, {
    prepare(engine) {
      const { db } = engine;
      engine.db = new Proxy(db, {
        get(target, name) {
          if (name !== 'transaction') return Reflect.get(target, name);
          return (...work: Parameters<typeof db.transaction>) =>
            stopped ? Promise.reject(new Denied(503)) : target.transaction(...work);
        }
      });
    }
  });
  const { phone } = await account();
  const app = new PhoneCall(origin, (await phone()).headers);
  assert.equal((await app.start()).type, 'ready');
  stopped = true;
  assert.deepEqual(await app.until(is('end')), { type: 'end', error: 'shutdown', retry: true });
});

test('605.4 · 每种失败 每种失败都有自己的代码，写明能不能重试', async t => {
  const lab = await deviceLab(t);
  const { origin, account, texts, engine, minimum } = lab;
  const { speechOn, phone, request, query } = await account();
  const { headers } = await phone();
  const app = new PhoneCall(origin, headers);
  const refused = async (start: object = {}, own = headers) => {
    const call = new PhoneCall(origin, own);
    const end = await call.start(start);
    assert.equal((await call.gone()).code, 1000);
    assert.equal(end.retry, voiceEnds[end.error as keyof typeof voiceEnds].retry, end.error);
    return end.error;
  };
  assert.equal(await refused({ receiver: 'openai' }), 'recording_consent');
  assert.equal(await refused({ conversation: crypto.randomUUID() }), 'not_found');
  assert.equal(await refused({ resume: 'x' }), 'invalid_request');
  assert.equal(await refused({}, { ...headers, 'X-Momo-App': 'web/1.0.0' }), 'invalid_request');
  minimum.set('android', '2.0.0');
  assert.equal(await refused(), 'app_outdated');
  minimum.clear();
  const { transcribe } = engine;
  engine.transcribe = undefined;
  assert.equal(await refused(), 'recording_unavailable');
  engine.transcribe = transcribe;

  const { id } = await (await request('/conversations', 'POST')).json();
  assert.equal((await app.start({ conversation: id })).type, 'ready');
  const say = async (text: string) => {
    texts.push(text);
    const from = app.press(babble(400));
    const problem = await app.until(is('problem'), from);
    assert.equal(problem.retry, voiceProblems[problem.error as keyof typeof voiceProblems].retry);
    return problem.error;
  };
  // 没同意朗读：文字照常，说明为什么没有声音。
  assert.equal(await say('你好'), 'speech_off');
  assert.ok(app.told.some(is('reply')));
  await speechOn();
  assert.equal(await say('。'), 'no_speech');
  assert.equal(await say('长'.repeat(2001)), 'text_too_long');
  engine.transcribe = async () => {
    throw new Error('down');
  };
  assert.equal(await say(''), 'transcription_failed');
  texts.length = 0;
  const { Denied } = await import('../dist/chat/store.js');
  engine.transcribe = async () => {
    throw new Denied(429);
  };
  assert.equal(await say(''), 'transcription_limit');
  texts.length = 0;
  engine.transcribe = transcribe;
  engine.externalSpeech = [{ ...lab.speech, dailyCharacters: 1 }];
  assert.equal(await say('再说一句'), 'speech_limit');
  // 说明换了还没同意：说清楚去哪里同意，不叫人再说一次。
  engine.hosted = true;
  const before = app.told.length;
  assert.equal(await say('我不想活了'), 'notice_needed');
  assert.match((await app.until(is('speaking'), before)).text, /^说明更新了.*请先在手机或网页上.*联系当地紧急服务/);
  await app.until(is('quiet'), before);
  engine.hosted = false;
  // 会话在别处删掉了：指定的会话没有了，不会换一个存。
  assert.equal((await request(`/conversations/${id}`, 'DELETE')).status, 204);
  assert.equal(await say('还在吗'), 'not_sent');
  assert.equal((await query(sql`select 1 from conversations where revoked_at is null`)).length, 0);

  // 另一台设备接通，这边挂断。
  const other = new PhoneCall(origin, (await phone('另一台')).headers);
  assert.equal((await other.start()).type, 'ready');
  assert.deepEqual(await app.until(is('end')), { type: 'end', error: 'elsewhere', retry: false });
  // 这个登录在别处停用，通话马上结束。
  const logins = await (await request('/sessions')).json();
  for (const { id, client } of logins)
    if (client === 'android') assert.equal((await request(`/sessions/${id}`, 'DELETE')).status, 204);
  assert.equal((await other.until(is('end'))).error, 'signed_out');
  assert.equal(await refused(), 'signed_out');
});

test('605.5 · 刚说完就断线：存下的只有一条，没存下的说得清，都不重发', async t => {
  const { origin, account, engine } = await deviceLab(t, { resumeMs: 1000 });
  const { phone, query } = await account();
  const app = new PhoneCall(origin, (await phone()).headers);
  const { call } = await app.start();
  let answer = Promise.withResolvers<Transcript>();
  engine.transcribe = () => answer.promise;
  const turns = () => query(sql`select client_message_id,conversation_id from turns`);
  const check = async (message: string) => {
    const from = app.told.length;
    app.send({ type: 'check', message });
    return app.until(is('checked', { message }), from);
  };
  // 断线时还在转文字，接上以后存下来。
  let from = app.press(babble(400));
  const { message } = await app.until(is('state', { state: 'thinking' }), from);
  app.drop();
  await delay(200);
  const back = app.told.length;
  assert.equal((await app.start({ resume: call })).resumed, true);
  // 编号再说一次：第一次可能没收到，没有编号就没法问。
  await app.until(is('state', { state: 'thinking', message }), back);
  assert.equal((await check(message)).state, 'working');
  answer.resolve({ text: '我到家了' });
  await app.until(is('reply', { message }), from);
  const [turn, ...more] = await turns();
  assert.deepEqual([turn.client_message_id, more], [message, []]);
  assert.deepEqual(await check(message), {
    type: 'checked',
    message,
    state: 'stored',
    conversation: turn.conversation_id
  });
  // 断得太久：还没转完的不存。
  answer = Promise.withResolvers();
  from = app.press(babble(400));
  const lost = (await app.until(is('state', { state: 'thinking' }), from)).message;
  assert.notEqual(lost, message);
  app.drop();
  await delay(1500);
  answer.resolve({ text: '这句没发出去' });
  assert.equal((await app.start({ resume: call })).error, 'call_ended');
  assert.equal((await app.start()).type, 'ready');
  assert.equal((await check(lost)).state, 'missing');
  // 断线后存下的，新的通话里也问得到。
  assert.equal((await check(message)).state, 'stored');
  assert.equal((await turns()).length, 1);
  // 存下了，但数据库的应答丢了：用同一个编号再存一次，还是只有一条。
  engine.transcribe = async () => ({ text: '我出门了' });
  const { db } = engine;
  let lostAnswers = 0;
  engine.db = new Proxy(db, {
    get(target, name) {
      if (name !== 'transaction') return Reflect.get(target, name);
      return async (...work: Parameters<typeof db.transaction>) => {
        const result = await target.transaction(...work);
        if (!lostAnswers && (await turns()).length === 2) {
          lostAnswers++;
          throw new Error('connection lost');
        }
        return result;
      };
    }
  });
  from = app.press(babble(400));
  await app.until(is('reply'), from);
  assert.equal(lostAnswers, 1);
  assert.equal((await turns()).length, 2);
});

test('605.6 · 手机的登录只能进手机入口，设备的只能进设备入口，网页的都不行', async t => {
  const { origin, account, plug } = await deviceLab(t);
  const { linked, phone, request } = await account();
  const { device } = await linked();
  const { headers } = await phone();
  const end = async (own: Record<string, string>) => (await new PhoneCall(origin, own).start()).error;
  const app = { 'X-Momo-App': 'android/1.0.0' };
  assert.equal((await new PhoneCall(origin, headers).start()).type, 'ready');
  assert.equal(await end({ ...app, Authorization: `Bearer ${device.stored.token}` }), 'signed_out');
  const cookie = await (async () => {
    // 网页的登录在 Cookie 里，这里照原样带上。
    let sent = '';
    const { fetch } = globalThis;
    globalThis.fetch = async (input, init) => {
      sent = new Headers(init?.headers).get('cookie') ?? sent;
      return fetch(input, init);
    };
    await request('/conversations').finally(() => (globalThis.fetch = fetch));
    return sent;
  })();
  assert.match(cookie, /=/);
  assert.equal(await end({ ...app, Cookie: cookie }), 'signed_out');
  assert.equal(await end({ ...app, Authorization: `Bearer ${cookie.split('=')[1]}` }), 'signed_out');
  assert.equal((await device.connect()).type, 'hello');
  for (const token of [headers.Authorization!.slice(7), cookie.split('=')[1]!]) {
    const stolen = plug();
    Object.assign(stolen.stored, { ...device.stored, token });
    await assert.rejects(stolen.connect(), /refused 401/);
  }
});
