import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { afterEach, expect, test, vi } from 'vitest';
import { opusPackets, PhoneCall, type Told } from './phone-call.ts';
import { babble, join, silence, wavFile } from './voice-sound.ts';

// MOMO-US-605, 612: what a phone is told when it takes a call up again. The connection, the call and the detector are
// the real ones. Logins, storage and answers are stand-ins, so it needs no database. The same over the whole server is
// in phone-voice.integration.ts.
vi.setConfig({ testTimeout: 20_000 });
const crisis = '请马上打电话求助。';
const stored = vi.hoisted(() => new Map<string, { state: string; reply: string; kind: string }>());
vi.mock('../dist/chat/logins.js', async original => ({
  ...(await original<object>()),
  phoneSession: async () => ({ user: 'u', id: 'l' })
}));
vi.mock('../dist/chat/store.js', async original => {
  // A question names the sentence it is about.
  const execute = async ({ queryChunks }: { queryChunks: unknown[] }) => ({
    rows: queryChunks.flatMap(chunk => stored.get(chunk as string) ?? [])
  });
  return {
    ...(await original<object>()),
    authorized: async (_db: unknown, _session: unknown, run: (tx: object) => unknown) => run({ execute }),
    renewSession: async () => {},
    conversation: async (_tx: unknown, id: string) => ({ id })
  };
});
vi.mock('../dist/chat/submit.js', () => ({
  async submitTurn(_engine: unknown, _session: unknown, conversation_id: string, id: string, input: string) {
    const kind = input === '我不想活了' ? 'crisis' : 'normal';
    const reply = kind === 'crisis' ? crisis : `答：${input}`;
    stored.set(id, { state: 'committed', reply, kind, ...{ reply_id: id, reply_tone: null, conversation_id } });
    return { id, state: 'committed', urgent: kind === 'crisis' };
  }
}));
const { createEngine } = await import('../dist/chat/engine.js');
const { callDesk } = await import('../dist/voice/call.js');
const { phoneVoice } = await import('../dist/voice/phone.js');
const { withVoice } = await import('../dist/voice/socket.js');

const after: (() => void)[] = [];
afterEach(() => {
  for (const close of after.splice(0)) close();
  stored.clear();
});
async function lab() {
  const engine = createEngine({} as any, {} as any, () => true);
  // What is heard, in turn. A test that wants to wait gives a promise.
  const texts: (string | Promise<string>)[] = [];
  engine.transcribe = async () => ({ text: await texts.shift()! });
  const woken: [string, boolean?][] = [];
  const desk = callDesk(engine, (...who) => void woken.push(who));
  const audio = new Uint8Array(wavFile(babble(400, 24_000)));
  const shelf = { forReply: async ({ kind, text }) => (kind === 'crisis' ? { text, audio } : undefined) } as any;
  const app = new Hono();
  const settings = { key: 'k', idleMs: 1000, minimum: async () => undefined };
  app.get('/api/v1/voice', phoneVoice(engine, settings, { desk, shelf, rest: async () => undefined }, 4000));
  const server = serve({ ...withVoice(app), port: 0, hostname: '127.0.0.1' });
  await once(server, 'listening');
  after.push(() => {
    desk.stop();
    (server as any).closeAllConnections();
    server.close();
  });
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const phone = () => new PhoneCall(origin, { 'X-Momo-App': 'android/1.0.0', Authorization: 'Bearer t' });
  const first = phone();
  const { call } = await first.start({ conversation: randomUUID() });
  // The first connection still looks alive to the server. What it was told since the loss, the phone never saw.
  const back = async () => {
    const next = phone();
    expect((await next.start({ resume: call })).resumed).toBe(true);
    return next;
  };
  return { desk, engine, texts, woken, phone: first, back };
}
const is =
  (type: string, more: object = {}) =>
  (told: Told) =>
    told.type === type && Object.entries(more).every(([key, value]) => told[key] === value);
const listening = is('state', { state: 'listening' });
// Everything up to the state things are really in, which comes without a number.
async function repeated(app: PhoneCall) {
  const last = await app.until(told => told.type === 'state' && !told.message);
  return app.told.slice(1, app.told.indexOf(last) + 1);
}
const short = (told: Told[]) =>
  told.map(({ type, state, error, why, text }) => [type, state ?? error ?? why ?? text].join('/'));
// A microphone that stays on is heard all the time, also when nobody talks.
function microphone(app: PhoneCall) {
  const [packet] = opusPackets(silence(60));
  const running = setInterval(() => app.raw(packet!), 60);
  after.push(() => clearInterval(running));
}

test('612.8, 605.3 · 编号、听到的文字和回复都丢了，接回后再说一次，编号不变，不念第二遍', async () => {
  const { texts, phone, back } = await lab();
  texts.push('我到家了');
  const from = phone.press(babble(400));
  const { message } = await phone.until(is('state', { state: 'thinking' }), from);
  await phone.until(listening, from + 1);
  const again = await back();
  const told = await repeated(again);
  expect(short(told)).toEqual(['state/thinking', 'heard/我到家了', 'reply/答：我到家了', 'state/listening']);
  expect(told.slice(0, 3).map(told => told.message)).toEqual([message, message, message]);
  expect(told[2]).toEqual(phone.told.find(is('reply')));
  await delay(300);
  expect(again.told).toHaveLength(told.length + 1);
  // 再断一次也一样。只存了一条。
  expect(await repeated(await back())).toEqual(told);
  expect([...stored.keys()]).toEqual([message]);
});

test('612.8, 605.5 · 接回时还在处理：手机拿到编号，问得到；没人连着时答好的也补上', async () => {
  const { texts, phone, back } = await lab();
  const words = Promise.withResolvers<string>();
  texts.push(words.promise);
  const { message } = await phone.until(is('state', { state: 'thinking' }), phone.press(babble(400)));
  const again = await back();
  expect(await repeated(again)).toEqual([
    { type: 'state', state: 'thinking', message },
    { type: 'state', state: 'thinking' }
  ]);
  again.send({ type: 'check', message });
  expect((await again.until(is('checked'))).state).toBe('working');
  again.drop();
  await delay(100);
  words.resolve('后来呢');
  await vi.waitFor(() => expect(stored.size).toBe(1));
  const last = await back();
  await last.until(listening);
  expect(short(last.told.filter(({ type }) => type === 'heard' || type === 'reply'))).toEqual([
    'heard/后来呢',
    'reply/答：后来呢'
  ]);
});

test('612.8 · 没成的一句，接回后带着编号说明原因；更早的一句不会再来', async () => {
  const { texts, phone, back } = await lab();
  texts.push('你好', '。');
  await phone.until(listening, phone.press(babble(400)) + 1);
  const from = phone.press(babble(400));
  const { message } = await phone.until(is('problem', { error: 'no_speech' }), from);
  expect(await repeated(await back())).toEqual([
    { type: 'state', state: 'thinking', message },
    { type: 'problem', error: 'no_speech', retry: true, message },
    { type: 'state', state: 'listening' }
  ]);
});

test('612.8, 605.3 · 说到一半断线：接回后请用户再说一次，只说一遍；没在说话就不提', async () => {
  const { texts, phone, back } = await lab();
  phone.listen('realtime');
  phone.speak(silence(600));
  await delay(200);
  const quiet = await back();
  expect(await repeated(quiet)).toEqual([{ type: 'state', state: 'listening' }]);
  // 说完整的一句不算说到一半。
  texts.push('我到家了');
  quiet.speak(join(babble(1200), silence(1100)));
  await quiet.until(is('reply'));
  await quiet.until(listening, quiet.told.findIndex(is('reply')));
  quiet.speak(babble(900));
  await delay(500);
  const cut = await back();
  const told = await repeated(cut);
  expect(short(told.slice(-2))).toEqual(['problem/no_speech', 'state/listening']);
  expect(told.at(-2)).toEqual({ type: 'problem', error: 'no_speech', retry: true });
  // 按住说话，还没松开。中间有一会儿没人连着。
  cut.listen('manual');
  cut.speak(babble(400));
  await delay(200);
  cut.drop();
  await delay(200);
  const held = await back();
  expect((await repeated(held)).filter(is('problem'))).toHaveLength(1);
  expect((await repeated(await back())).filter(is('problem'))).toEqual([]);
  expect(stored.size).toBe(1);
});

test('612.8, 605.3 · 求助提示发给了断掉的连接，后面还有一句：接回后先看到、再念一遍求助提示，才轮到下一句', async () => {
  const { texts, phone, back } = await lab();
  texts.push('我不想活了', '算了');
  phone.press(babble(400));
  const from = phone.press(babble(400));
  await phone.until(is('speaking'), from);
  // Nothing goes through any more, and nobody was told.
  (phone as any).socket.pause();
  await delay(1500);
  const again = await back();
  microphone(again);
  await again.until(is('reply', { text: '答：算了' }));
  const told = short(again.told.filter(({ type }) => type !== 'ready'));
  const next = told.indexOf('heard/算了');
  expect(told.slice(0, 4)).toEqual(['state/thinking', 'heard/我不想活了', `reply/${crisis}`, 'state/thinking']);
  expect(told.slice(4, next)).toContain(`speaking/${crisis}`);
  expect(told.slice(4, next)).toContain('quiet/done');
  expect(stored.size).toBe(2);
});

test('612.8, 605.3 · 求助提示念给了断掉的连接，后面没有别的话：接回后也从头再念', async () => {
  const { texts, phone, back } = await lab();
  texts.push('我不想活了');
  await phone.until(is('speaking'), phone.press(babble(400)));
  (phone as any).socket.pause();
  await delay(1500);
  const again = await back();
  microphone(again);
  await again.until(is('quiet', { why: 'done' }), 0, 5000);
  await again.until(listening);
  expect(again.told.filter(is('speaking', { text: crisis }))).toHaveLength(1);
  expect(again.sound.length).toBeGreaterThanOrEqual(5);
  expect(stored.size).toBe(1);
});

test('612.8, 605.3 · 通话已经由新连接接走，旧连接上晚到的声音和消息都不算', async () => {
  const { texts, phone, back } = await lab();
  phone.listen('realtime');
  // It does not learn that it was closed, and what it sends still arrives.
  (phone as any).socket.pause();
  const again = await back();
  await again.until(listening);
  const from = again.told.length;
  texts.push('给妈妈打电话');
  for (const late of [
    () => phone.speak(join(babble(1200), silence(1100))),
    () => phone.press(babble(400)),
    () => phone.send({ type: 'end' })
  ]) {
    late();
    await delay(400);
    expect(again.told.slice(from)).toEqual([]);
  }
  // 新连接接着听，只存它说的一句。
  again.speak(join(babble(1200), silence(1100)));
  await again.until(is('reply', { text: '答：给妈妈打电话' }), from);
  expect(stored.size).toBe(1);
});

test('612.8 · 连接好好的时候，求助提示念完马上轮到下一句，不多念', async () => {
  const { texts, phone } = await lab();
  texts.push('我不想活了', '算了');
  phone.press(babble(400));
  const from = phone.press(babble(400));
  microphone(phone);
  const { message } = await phone.until(is('quiet', { why: 'done' }), from);
  const done = performance.now();
  await phone.until(is('reply', { text: '答：算了' }), from);
  expect(performance.now() - done).toBeLessThan(3000);
  expect(phone.told.filter(is('speaking', { message }))).toHaveLength(1);
});

test('603.5 · 不能接回的连接（设备）照旧：求助提示说完，不用等对方有动静就轮到下一句', async () => {
  const { desk, texts } = await lab();
  texts.push('我不想活了', '算了');
  const told: string[] = [];
  const note =
    (name: string) =>
    (...[, what]: unknown[]) =>
      void told.push(`${name}/${(what as { text?: string })?.text ?? what}`);
  const sink = {
    ...{ state() {}, sound() {}, end() {}, speaking() {} },
    ...{ heard: note('heard'), replied: note('replied'), quiet: note('quiet'), problem: note('problem') }
  };
  const call = desk.open({ user: 'other', id: 'd' }, { agreed: 'momo', conversation: randomUUID() }, sink);
  for (let i = 0; i < 2; i++) {
    call.listen('manual');
    for (const packet of opusPackets(babble(400))) call.sound(packet);
    call.release();
  }
  await vi.waitFor(() => expect(told).toHaveLength(6), 5000);
  const rest = ['heard/算了', 'replied/答：算了', 'quiet/off'];
  expect(told).toEqual(['heard/我不想活了', `replied/${crisis}`, 'quiet/off', ...rest]);
});

test('001.19 · 通话里说有危险，也写明不用等位置；平常的话照常排队', async () => {
  const { texts, woken, phone } = await lab();
  texts.push('我不想活了', '我到家了');
  phone.press(babble(400));
  phone.press(babble(400));
  await vi.waitFor(() => expect(woken).toHaveLength(2), 10_000);
  expect(woken).toEqual([
    ['u', true],
    ['u', false]
  ]);
});
