import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';
import type { TestContext } from 'node:test';
import type { AppTokens, Reply } from '@meetmomo/momo-contract';
import type { Draft } from '@meetmomo/momo-wording';
import { deviceLab } from '../../api/tests/device-lab.ts';
import { opusPackets } from '../../api/tests/phone-call.ts';
import { babble, join, silence } from '../../api/tests/voice-sound.ts';
import { apiClient, type Fetch } from '../src/client.ts';
import { openConversation, type DraftBox, type View } from '../src/conversation.ts';
import { openLine, type CallView, type Dial, type Line } from '../src/line.ts';
import { badNetwork } from './bad-network.ts';

// The app's own code against the real server (MOMO-US-611, 612). Only the screen, the microphone and the loudspeaker
// are missing.
const { WebSocket } = createRequire(new URL('../../api/package.json', import.meta.url))('ws');
async function until<T>(read: () => T | undefined | false, ms = 20_000): Promise<T> {
  for (const end = performance.now() + ms; performance.now() < end; await delay(20)) {
    const found = read();
    if (found) return found;
  }
  throw new Error('nothing came');
}
async function install(t: TestContext, options = {}, loss?: { loss: number; seed: number }) {
  const lab = await deviceLab(t, options);
  // Everything the app sends goes through it. The page of the same account does not.
  const between = loss && (await badNetwork(t, lab.origin, loss));
  const mine = await lab.account();
  let tokens: AppTokens | undefined;
  const drafts = new Map<string, Draft>();
  const box: DraftBox = {
    read: async id => drafts.get(id),
    write: async (id, draft) => void (draft ? drafts.set(id, draft) : drafts.delete(id))
  };
  // What the network does with a request: pass it on, lose it, or lose only the answer.
  const network = { mode: 'on' as 'on' | 'off' | 'no-answer' };
  const go: Fetch = async (url, init) => {
    if (network.mode === 'off') throw new TypeError('Network request failed');
    const answer = await fetch(url, init);
    if (network.mode === 'no-answer' && init.method === 'POST') throw new TypeError('Network request failed');
    return answer;
  };
  const ended: string[] = [];
  const start = () =>
    apiClient({
      server: between?.origin ?? lab.origin,
      app: 'android/1.0.0',
      fetch: go,
      vault: { read: async () => tokens, write: async next => void (tokens = next) },
      ended: why => ended.push(why)
    });
  const client = start();
  await client.enter('/login', { user: mine.name, password: mine.password, clientName: '测试手机' });
  const { id } = await client.call<{ id: string }>('POST', '/conversations');
  const open = (client_ = client) => {
    const conversation = openConversation(client_, id, box);
    t.after(() => conversation.leave());
    return conversation;
  };
  return { ...lab, mine, client, start, id, open, network, drafts, ended, between };
}
const said = ({ replies }: View) => replies.map(({ input }) => input);

test('611.1 · 登录、发送、收到回复，和网页看到的一样；网页发的也马上看到', async t => {
  const { open, id, mine } = await install(t);
  const chat = open();
  chat.enter();
  for (const text of ['你好', '今天下雨了', '晚上吃什么']) {
    await until(() => chat.get().dataVersion);
    chat.type(text);
    assert.ok(await chat.send());
    assert.equal(chat.get().draft.text, '');
  }
  await until(() => chat.get().replies.length === 3);
  await mine.request(`/conversations/${id}/turns`, 'POST', {
    client_message_id: crypto.randomUUID(),
    input: '网页上说的'
  });
  await until(() => chat.get().replies.length === 4);
  const page = await (await mine.request(`/conversations/${id}/turns`)).json();
  assert.deepEqual(chat.get().replies, page.replies);
});

test('611.2 · 断网、应答丢失、App 被关掉：没发出去的字还在，发出去的只有一条', async t => {
  const { open, network, drafts, start } = await install(t);
  const chat = open();
  await chat.read();
  network.mode = 'off';
  chat.type('我快到了');
  assert.equal(await chat.send(), undefined);
  assert.deepEqual(
    [chat.get().draft.text, chat.get().problem?.code, chat.get().online],
    ['我快到了', 'offline', false]
  );
  // 应答丢了：核对以后发现已经存下，输入框清空，不再提示失败。
  network.mode = 'no-answer';
  assert.equal(await chat.send(), undefined);
  assert.deepEqual([chat.get().draft.text, chat.get().problem], ['', undefined]);
  await until(() => said(chat.get()).length === 1 || void chat.read());
  assert.deepEqual(said(chat.get()), ['我快到了']);
  // 发送时系统把 App 关掉：重新打开后，字还在，编号也还是原来的，只会有一条。
  network.mode = 'no-answer';
  const [draft] = [{ text: '路上有点堵', retry: undefined as any }];
  chat.type(draft.text);
  const sending = chat.send();
  await until(() => [...drafts.values()][0]?.retry);
  const kept = structuredClone([...drafts.entries()]);
  await sending;
  network.mode = 'on';
  for (const [key, value] of kept) drafts.set(key, value);
  const later = open(start());
  await later.read();
  assert.equal(later.get().draft.text, '');
  await until(() => said(later.get()).length === 2 || void later.read());
  assert.deepEqual(said(later.get()), ['我快到了', '路上有点堵']);
  // 打了一半的字，关掉再打开还在。
  later.type('对了');
  const last = open(start());
  await last.read();
  assert.equal(last.get().draft.text, '对了');
});

test('012.3 · 手机上开着会话时，在网页上写了说明又撤回：手机改选以前读到的是服务器现在的那份', async t => {
  const { open, mine } = await install(t);
  const chat = open();
  chat.enter();
  await until(() => chat.get().dataVersion);
  chat.type('你好');
  await chat.send();
  const { reply_id } = await until(() => chat.get().replies[0]);
  const shown = () => chat.get().replies[0]!.feedback;
  const web = (method: string, body?: object) => mine.request(`/replies/${reply_id}/feedback`, method, body);
  const written = { category: 'wrong_memory', note: '上次我说的是周四。', improve: true };
  assert.equal((await web('PUT', written)).status, 200);
  assert.equal(shown(), undefined);
  const { category, note, improve } = (await chat.rated(reply_id))!;
  assert.deepEqual({ category, note, improve }, written);
  assert.equal(shown()?.note, written.note);
  assert.equal((await web('DELETE')).status, 204);
  // Coming back to the app does not tell it either.
  chat.leave();
  chat.enter();
  await chat.read();
  assert.equal(shown()?.note, written.note);
  assert.equal(await chat.rated(reply_id), undefined);
  assert.equal(shown(), undefined);
});

test('611 · 网页上忘掉、删除会话、停用登录，手机跟着变', async t => {
  const { open, mine, id, ended, drafts } = await install(t);
  await mine.request('/memory', 'PUT', { enabled: true });
  const chat = open();
  chat.enter();
  await until(() => chat.get().dataVersion);
  chat.type('我住在成都');
  await chat.send();
  await until(() => said(chat.get()).length === 1);
  const { revision } = await (await mine.request('/deletions/preview', 'POST', { key: 'city' })).json();
  assert.equal((await mine.request('/deletions', 'POST', { key: 'city', revision })).status, 201);
  await until(() => said(chat.get()).length === 0);
  chat.type('还没发');
  await until(() => drafts.size === 1);
  await mine.request(`/conversations/${id}`, 'DELETE');
  await until(() => chat.get().removed);
  assert.deepEqual([chat.get().replies, chat.get().draft.text, drafts.size], [[] as Reply[], '', 0]);
  const logins = await (await mine.request('/sessions')).json();
  await mine.request(`/sessions/${logins.find(({ client }) => client === 'android').id}`, 'DELETE');
  await chat.read();
  assert.deepEqual(ended, ['signed_out']);
});

// A microphone that hears what the test says, and a loudspeaker that counts.
function speaker() {
  const played: number[] = [];
  let hear: ((packet: Uint8Array) => void) | undefined;
  let flushes = 0;
  let paused = false;
  return {
    played,
    sound: {
      start: async (packet: (packet: Uint8Array) => void) => void (hear = packet),
      play: (packet: Uint8Array) => void played.push(packet.length),
      flush: () => void flushes++,
      pause: async () => void (paused = true),
      resume: async () => void (paused = false),
      wait: (ms: number) => delay(ms),
      stop: async () => void (hear = undefined)
    },
    say(ms = 1200) {
      for (const packet of opusPackets(join(silence(300), babble(ms), silence(1100)))) if (!paused) hear?.(packet);
    },
    hear: (packet: Uint8Array) => hear?.(packet),
    get on() {
      return !!hear;
    },
    get flushes() {
      return flushes;
    }
  };
}

test('612 · 接通、说话、插话、断网接回、暂停、挂断', async t => {
  const { client, id, mine, texts, open } = await install(t, { replyMs: 3000, resumeMs: 3000 });
  await mine.speechOn();
  const sockets: InstanceType<typeof WebSocket>[] = [];
  const dial: Dial = (url, headers) => {
    const socket = new WebSocket(url, { headers });
    sockets.push(socket);
    return socket;
  };
  const phone = speaker();
  const line = openLine(client, dial, phone.sound, { conversation: id });
  const seen: CallView[] = [];
  line.subscribe(() => seen.push(line.get()));
  const phase = (wanted: string) => until(() => line.get().phase === wanted && line.get());
  await line.start();
  await phase('listening');
  texts.push('讲个故事', '换一个', '后来呢', '好了');
  phone.say();
  const { heard, said: reply } = await phase('speaking');
  assert.equal(heard, '讲个故事');
  await until(() => phone.played.length > 3);
  // 插话：马上安静，听新的一句。
  const before = phone.flushes;
  phone.say();
  await until(() => phone.flushes > before);
  await until(() => line.get().heard === '换一个');
  const { said: second } = await phase('speaking');
  // 网络断了：自己接回来，接着听，刚才的文字一直在。
  sockets.at(-1)!.terminate();
  await phase('reconnecting');
  await phase('listening');
  const back = seen.slice(seen.findIndex(({ phase }) => phase === 'reconnecting'));
  const again = back.find(({ phase }) => phase === 'listening')!;
  assert.deepEqual([again.heard, again.said], ['换一个', second]);
  assert.equal(sockets.length, 2);
  // 服务器再说一次的都已经显示过，所以不知道有没有漏掉什么。下一句开始就收起。
  assert.equal(again.sayAgain, true);
  phone.say();
  await until(() => line.get().heard === '后来呢');
  assert.ok(!line.get().sayAgain);
  await phase('speaking');
  // 来电话：停下来，不录也不放，点了才继续。
  line.pause();
  const count = phone.played.length;
  phone.say();
  await delay(600);
  assert.deepEqual([line.get().phase, phone.played.length], ['paused', count]);
  await line.resume();
  phone.say();
  await until(() => line.get().heard === '好了');
  await phase('speaking');
  line.end();
  assert.deepEqual([line.get().ended, phone.on], [{ error: 'hangup', retry: false }, false]);
  const chat = open();
  await until(() => said(chat.get()).length === 4 || void chat.read());
  assert.deepEqual(said(chat.get()), ['讲个故事', '换一个', '后来呢', '好了']);
  assert.equal(chat.get().replies[0]!.reply, reply);
  assert.deepEqual([...new Set(seen.map(({ phase }) => phase))].sort(), [
    'ended',
    'listening',
    'paused',
    'reconnecting',
    'speaking',
    'thinking'
  ]);
});

test('612 · 网络断了却没人告诉手机：12 秒后自己重连，断开时答好的一句看得到，没收到编号也一样', async t => {
  const { client, id, mine, texts, engine } = await install(t, { replyMs: 300 });
  await mine.speechOn();
  // A lift: the connection stays, and nothing gets through in either direction. What the server says is lost first.
  let lift = false;
  let deaf = false;
  const dial: Dial = (url, headers) => {
    const socket = new WebSocket(url, { headers });
    const line = {
      onopen: undefined as (() => void) | undefined,
      onmessage: undefined as ((event: { data: unknown }) => void) | undefined,
      onclose: undefined as (() => void) | undefined,
      onerror: undefined,
      binaryType: 'arraybuffer',
      get readyState() {
        return lift ? 1 : socket.readyState;
      },
      send: (data: string | Uint8Array) => void (lift || socket.send(data)),
      close: () => socket.terminate()
    };
    socket.binaryType = 'arraybuffer';
    socket.onopen = () => line.onopen?.();
    socket.onmessage = ({ data }: { data: unknown }) => lift || deaf || line.onmessage?.({ data });
    socket.onclose = () => lift || line.onclose?.();
    return line as unknown as ReturnType<Dial>;
  };
  const phone = speaker();
  const line = openLine(client, dial, phone.sound, { conversation: id });
  t.after(() => line.end());
  await line.start();
  await until(() => line.get().phase === 'listening');
  const { transcribe } = engine;
  engine.transcribe = async (...all: Parameters<typeof transcribe>) => {
    lift = true;
    return transcribe(...all);
  };
  texts.push('我在电梯里');
  deaf = true;
  phone.say();
  await until(() => lift);
  assert.equal(line.get().phase, 'listening');
  const from = performance.now();
  await until(() => line.get().phase === 'reconnecting');
  const waited = performance.now() - from;
  assert.ok(waited > 6000 && waited < 14_000, String(waited));
  lift = deaf = false;
  engine.transcribe = transcribe;
  const { heard, said, sayAgain } = await until(() => line.get().phase === 'listening' && line.get());
  assert.deepEqual([heard, !!said, !!sayAgain], ['我在电梯里', true, false]);
});

test('612 · 没同意录音、别处接通、断得太久，都说得清，不会自己重新录音', async t => {
  const { client, engine, mine, start } = await install(t, { resumeMs: 300 });
  await mine.speechOn();
  const sockets: InstanceType<typeof WebSocket>[] = [];
  let network = true;
  const dial: Dial = (url, headers) => {
    const socket = new WebSocket(network ? url : 'ws://127.0.0.1:9', { headers });
    sockets.push(socket);
    return socket;
  };
  const call = async (receiver?: string, from = client) => {
    const phone = speaker();
    const line = openLine(from, dial, phone.sound, { receiver });
    await line.start();
    return { line, phone, ended: () => until(() => line.get().ended) };
  };
  const refused = await call('openai');
  assert.deepEqual(await refused.ended(), { error: 'recording_consent', retry: false });
  assert.equal(refused.phone.on, false);
  const one = await call();
  await until(() => one.line.get().phase === 'listening');
  const two = await call(undefined, start());
  assert.deepEqual(await one.ended(), { error: 'elsewhere', retry: false });
  // 刚说完一句就断网，断得比能接回的时间长。
  engine.transcribe = () => new Promise(() => {});
  two.phone.say();
  await until(() => two.line.get().phase === 'thinking');
  network = false;
  sockets.at(-1)!.terminate();
  await delay(600);
  network = true;
  assert.deepEqual(await two.ended(), { error: 'call_ended', retry: false });
  assert.equal(two.line.get().problem, 'unsure');
  assert.equal(two.phone.on, false);
});

// Ten sentences in one conversation over a bad network. The next one is said when the app shows the answer, says what
// went wrong, or listens again after the network was gone. Then it has to say something: why there is no answer, or that
// the user may have to say it again. When the call has ended, the user connects again.
async function tenSentences(t: TestContext, loss: number) {
  const { client, id, mine, engine, between } = await install(t, { replyMs: 300 }, { loss, seed: 1 });
  await mine.speechOn();
  let spoken = 0;
  engine.transcribe = async () => ({ text: `第 ${spoken} 句` });
  // A microphone that is on hears 60 ms in 60 ms, also when nobody talks.
  const phone = speaker();
  const [quiet] = opusPackets(silence(60));
  let words: Uint8Array[] = [];
  const hearing = setInterval(() => phone.hear(words.shift() ?? quiet!), 60);
  t.after(() => clearInterval(hearing));
  const calls: CallView[][] = [];
  const wiped: CallView[] = [];
  let line!: Line;
  const call = async () => {
    const views: CallView[] = [];
    calls.push(views);
    // Text may go only when the server says, with a new number, that the next sentence has begun.
    let begins = false;
    let number: string | undefined;
    const dial: Dial = (url, headers) => {
      const socket = new WebSocket(url, { headers });
      socket.on('message', (data: Buffer, binary: boolean) => {
        const { state, message } = binary ? {} : JSON.parse(String(data));
        begins = state === 'thinking' && !!message && message !== number;
        if (begins) number = message;
      });
      return socket;
    };
    const next = openLine(client, dial, phone.sound, { conversation: id });
    next.subscribe(() => {
      const [before, now] = [views.at(-1), next.get()];
      if (!begins && ((before?.heard && !now.heard) || (before?.said && !now.said))) wiped.push(now);
      begins = false;
      views.push(now);
    });
    line = next;
    await next.start();
  };
  t.after(() => line.end());
  await call();
  const answered: string[] = [];
  let silent = 0;
  while (spoken < 10) {
    // Nothing takes longer than this, or the app hangs.
    await until(() => line.get().phase === 'listening' || line.get().ended, 40_000);
    if (line.get().ended) {
      await call();
      continue;
    }
    const views = calls.at(-1)!;
    const from = views.length;
    const text = `第 ${++spoken} 句`;
    words = opusPackets(babble(600));
    const wrong = () => views.slice(from).some(({ problem }, i) => problem && problem !== views[from + i - 1]?.problem);
    await until(() => {
      const { heard, said, phase, ended } = line.get();
      if (heard === text && said) return answered.push(text);
      return (
        ended || wrong() || (phase === 'listening' && views.slice(from).some(({ phase }) => phase === 'reconnecting'))
      );
    }, 40_000);
    const { sayAgain, ended } = line.get();
    if (!answered.includes(text) && !wrong() && !sayAgain && !ended) silent++;
  }
  // What is still on its way.
  await delay(3000);
  const { replies } = await (await mine.request(`/conversations/${id}/turns`)).json();
  const stored: string[] = replies.map(({ input }) => input);
  const seen = calls.flat();
  const warned = seen.filter(({ phase }) => phase === 'reconnecting').length;
  // When the call ended before it could be taken up again, only the chat has the answer.
  const unseen = stored.filter(text => !seen.some(({ heard }) => heard === text)).length;
  const { lost, packets } = between!.count;
  t.diagnostic(`${lost} of ${packets} packets lost, ${calls.length} call(s), ${warned} times 网络不好`);
  t.diagnostic(`${answered.length} answered, ${stored.length} stored, ${unseen} of them never shown during the call`);
  t.diagnostic(`${silent} not answered, and the app did not say so`);
  assert.equal(new Set(stored).size, stored.length, stored.join());
  assert.deepEqual(
    answered.filter(text => !stored.includes(text)),
    []
  );
  assert.deepEqual(wiped, []);
  assert.equal(silent, 0);
  return { calls, answered, warned };
}
test(
  '612.8 · 延迟 300 毫秒，丢包 5% 和 30% 各说十句',
  { skip: !process.env.MOMO_BAD_NETWORK, concurrency: true },
  async t => {
    await Promise.all([
      t.test('612.8 · 丢 5%：正常聊，通话不断', async t => {
        const { calls, answered } = await tenSentences(t, 0.05);
        assert.equal(calls.length, 1);
        assert.ok(answered.length >= 9, answered.join());
      }),
      t.test('612.8 · 丢 30%：说明网络不好，文字还在，不卡死，也不重复发送', async t => {
        const { warned } = await tenSentences(t, 0.3);
        assert.ok(warned);
      })
    ]);
  }
);
