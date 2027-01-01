import { expect, test, vi } from 'vitest';
import type { Client } from '../src/client.ts';
import { openLine, type CallView, type Dial, type Sound } from '../src/line.ts';

// MOMO-US-612: a call whose connection was lost, without a server. The rest of a call is in server.integration.ts.
async function connected(pages: Client['call'] = async () => Promise.reject(new Error('not asked for'))) {
  const client = { server: 'https://momo.test', headers: async () => ({}), call: pages } as unknown as Client;
  const sockets: ReturnType<Dial>[] = [];
  const sent: unknown[] = [];
  const dial: Dial = () => {
    const send = (data: string | Uint8Array) => void sent.push(typeof data === 'string' ? JSON.parse(data) : 'sound');
    const socket = { readyState: 1, send, close: () => {} } as unknown as ReturnType<Dial>;
    sockets.push(socket);
    return socket;
  };
  const nothing = async () => {};
  let speak: (packet: Uint8Array) => void = () => {};
  const sound: Sound = {
    start: async packet => void (speak = packet),
    play: () => {},
    flush: () => {},
    pause: nothing,
    resume: nothing,
    stop: nothing,
    // Coming back is at once. Whether the network is silent is not asked here.
    wait: ms => (ms > 1000 ? new Promise(() => {}) : Promise.resolve())
  };
  const line = openLine(client, dial, sound, { conversation: 'c' });
  const seen: CallView[] = [];
  line.subscribe(() => seen.push(line.get()));
  const tell = (...messages: object[]) => {
    for (const message of messages) sockets.at(-1)!.onmessage!({ data: JSON.stringify(message) });
  };
  await line.start();
  tell({ type: 'ready', call: 'call', resumed: false }, { type: 'state', state: 'listening' });
  return {
    line,
    seen,
    sent,
    tell,
    speak: () => speak(new Uint8Array(1)),
    lose: () => sockets.at(-1)!.onclose!(),
    // Loses the connection and takes the call up again. Returns where the views after it begin.
    async back(...messages: object[]) {
      const count = sockets.length;
      sockets.at(-1)!.onclose!();
      await vi.waitFor(() => expect(sockets).toHaveLength(count + 1));
      const from = seen.length;
      tell({ type: 'ready', call: 'call', resumed: true }, ...messages);
      return from;
    }
  };
}
const thinking = (message: string) => ({ type: 'state', state: 'thinking', message });
const heard = (message: string, text = `说 ${message}`) => ({ type: 'heard', message, text });
const reply = (message: string, text = `答 ${message}`) => ({ type: 'reply', message, text, kind: 'normal' });
const problem = (error: string, message?: string) => ({ type: 'problem', error, retry: true, message });
const listening = { type: 'state', state: 'listening' };
const working = { type: 'state', state: 'thinking' };
const sentence = (message: string) => [thinking(message), heard(message), reply(message)];

test('612.8 · 会话超过 100 轮时断网再接回，断开时答好的一句也看得到，找到就不再往下读', async () => {
  const turns = Array.from({ length: 350 }, (_, i) => ({
    client_message_id: `m-${i + 1}`,
    input: `说 ${i + 1}`,
    reply: `答 ${i + 1}`
  }));
  const asked: string[] = [];
  const { line, tell, back } = await connected((async (_: string, path: string) => {
    asked.push(path);
    const after = Number(new URL(path, 'https://momo.test').searchParams.get('after'));
    return { replies: turns.slice(after, after + 100), cursor: after + 100, more: after + 100 < turns.length };
  }) as Client['call']);
  tell(thinking('m-250'));
  await back(listening, { type: 'checked', message: 'm-250', state: 'stored', conversation: 'c' });
  await vi.waitFor(() => expect(line.get()).toMatchObject({ phase: 'listening', heard: '说 250', said: '答 250' }));
  expect(asked).toEqual([0, 100, 200].map(after => `/conversations/c/turns?after=${after}`));
});

test('612.8 · 编号和回复都丢在断掉的连接里，接回后补上，不留着更早的一句', async () => {
  const { line, tell, back } = await connected();
  tell(...sentence('one'), listening);
  // 说「在听」以前，先把漏掉的补上。
  await back();
  expect(line.get().phase).toBe('reconnecting');
  tell(...sentence('two'), listening);
  expect(line.get()).toMatchObject({ phase: 'listening', heard: '说 two', said: '答 two' });
  expect(line.get().sayAgain).toBeFalsy();
  // 没成的一句也说得出原因。
  await back(thinking('three'), problem('transcription_failed', 'three'), listening);
  expect(line.get()).toMatchObject({ problem: 'transcription_failed', heard: undefined, said: undefined });
  expect(line.get().sayAgain).toBeFalsy();
});

test('612.8 · 接回后重复收到已经显示的内容，画面不闪，旧的问题不回来', async () => {
  const { seen, line, tell, back } = await connected();
  tell(...sentence('one'), listening);
  let from = await back(...sentence('one'), listening);
  expect(seen.slice(from).map(({ phase, heard, said }) => [phase, heard, said])).toEqual([
    ['listening', '说 one', '答 one']
  ]);
  // 只收到一半的，补上另一半，前一半一直在。
  tell(thinking('two'), heard('two'));
  from = await back(...sentence('two'), listening);
  expect(new Set(seen.slice(from).map(({ heard }) => heard))).toEqual(new Set(['说 two']));
  expect(line.get().said).toBe('答 two');
  tell(thinking('three'), problem('no_speech', 'three'), listening);
  const before = seen.length;
  await back(thinking('three'), problem('no_speech', 'three'), listening);
  expect(new Set(seen.slice(before).map(({ problem }) => problem))).toEqual(new Set(['no_speech']));
  // 后来又有别的问题，断线时收起，更早的那个也不回来。
  tell(problem('too_long'));
  from = await back(thinking('three'), problem('no_speech', 'three'), listening);
  expect(seen.slice(from).map(({ problem }) => problem)).toEqual([undefined]);
});

test('612.8 · 求助提示接回后一直看得到，重新念的时候也在', async () => {
  const { seen, line, tell, back } = await connected();
  const help = [thinking('one'), heard('one'), { ...reply('one', '请打电话'), kind: 'crisis' }];
  const speaking = [
    { type: 'speaking', message: 'one', text: '请打电话' },
    { type: 'state', state: 'speaking', message: 'one' }
  ];
  tell(...help, ...speaking);
  const from = await back(...help, working, ...speaking);
  expect(new Set(seen.slice(from).map(({ said }) => said))).toEqual(new Set(['请打电话']));
  expect(line.get()).toMatchObject({ phase: 'speaking' });
  // 断开时也许还说了别的。念完再提，求助提示还在。
  expect(line.get().sayAgain).toBeFalsy();
  tell({ type: 'quiet', message: 'one', why: 'done' }, listening);
  expect(line.get()).toMatchObject({ phase: 'listening', said: '请打电话', sayAgain: true });
});

test('612.8 · 念提醒时断线：接回后看得到被提醒盖住的回答；放歌时断线，歌名不闪', async () => {
  const { seen, line, tell, back } = await connected();
  const speaking = (message: string, text: string) => [
    { type: 'speaking', message, text },
    { type: 'state', state: 'speaking', message }
  ];
  tell(...sentence('one'), ...speaking('one', '休息一下吧。'));
  expect(line.get().said).toBe('休息一下吧。');
  await back(...sentence('one'), listening);
  // 回答是断线以前收到的，说明不了断开时有没有漏掉什么。
  expect(line.get()).toMatchObject({ phase: 'listening', heard: '说 one', said: '答 one', sayAgain: true });
  tell(...sentence('two'), ...speaking('two', '答 two'), listening, ...speaking('song', '《小星星》'));
  const from = await back(...sentence('two'), listening, ...speaking('song', '《小星星》'));
  expect(new Set(seen.slice(from).map(({ said }) => said))).toEqual(new Set(['《小星星》']));
});

test('612.8 · 问过的一句没成，后来的一句已经答了：不在它下面说没发出去', async () => {
  const { line, sent, tell, back } = await connected();
  const checks = () => sent.filter(message => (message as { type?: string }).type === 'check').length;
  tell(thinking('one'));
  await back(thinking('one'), working, { type: 'checked', message: 'one', state: 'working' });
  await vi.waitFor(() => expect(checks()).toBe(2));
  tell(problem('no_speech', 'one'), ...sentence('two'), listening);
  tell({ type: 'checked', message: 'one', state: 'missing' });
  expect(line.get()).toMatchObject({ phase: 'listening', said: '答 two', problem: undefined });
  // 也不再接着问。
  tell({ type: 'checked', message: 'one', state: 'working' });
  await new Promise(resolve => setTimeout(resolve));
  expect(checks()).toBe(2);
  // 没人说过结果的，后来又说了一句也要告诉用户。
  tell(thinking('three'));
  await back(...sentence('four'), listening, { type: 'checked', message: 'three', state: 'missing' });
  expect(line.get()).toMatchObject({ said: '答 four', problem: 'lost' });
});

test('612.8, 605.5 · 还在处理的一句，接回后知道编号，再断一次也问得到；已经知道结果的不用问', async () => {
  const { line, sent, tell, back } = await connected();
  const checks = () => sent.filter(message => (message as { type?: string }).type === 'check');
  await back(thinking('one'), heard('one'), working);
  expect(line.get()).toMatchObject({ phase: 'thinking', heard: '说 one' });
  expect(checks()).toEqual([]);
  await back(thinking('one'), heard('one'), working);
  expect(checks()).toEqual([{ type: 'check', message: 'one' }]);
  // 问的时候没成，原因已经收到：不会再改口说成没发出去。
  tell(problem('transcription_limit', 'one'), listening, { type: 'checked', message: 'one', state: 'missing' });
  expect(line.get().problem).toBe('transcription_limit');
  tell(...sentence('two'), { type: 'state', state: 'speaking', message: 'two' });
  await back(...sentence('two'), listening);
  expect(checks()).toHaveLength(1);
});

test('612.8 · 说到一半断线，接回后请用户再说一次；又断在半路，就再说一遍', async () => {
  const { line, seen, tell, back } = await connected();
  tell(...sentence('one'), listening);
  await back(...sentence('one'), problem('no_speech'), listening);
  expect(line.get()).toMatchObject({ phase: 'listening', problem: 'no_speech', said: '答 one' });
  expect(line.get().sayAgain).toBeFalsy();
  // 再说一次，又断在半路：先收起再出现，看得出说的是这一次。
  const before = seen.length;
  await back(...sentence('one'), problem('no_speech'), listening);
  expect(seen.slice(before).map(({ phase, problem }) => [phase, problem])).toEqual([
    ['reconnecting', undefined],
    ['reconnecting', 'no_speech'],
    ['listening', 'no_speech']
  ]);
});

test('612.8 · 不知道有没有漏掉时才请用户再说一次，下一句、再断线、暂停和挂断时收起', async () => {
  const { line, seen, tell, back, lose } = await connected();
  tell(...sentence('one'), listening);
  expect(seen.some(({ sayAgain }) => sayAgain)).toBe(false);
  // 接回后没有别的可说。
  await back(...sentence('one'), listening);
  expect(line.get()).toMatchObject({ phase: 'listening', said: '答 one', sayAgain: true });
  tell(thinking('two'));
  expect(line.get().sayAgain).toBeFalsy();
  tell(heard('two'), reply('two'), { type: 'state', state: 'speaking', message: 'two' });
  // 念到一半断的：先收到在想，停下后才在听。
  await back(...sentence('two'), working);
  expect(line.get().sayAgain).toBeFalsy();
  tell({ type: 'quiet', message: 'two', why: 'interrupted' }, listening);
  expect(line.get().sayAgain).toBe(true);
  lose();
  expect(line.get()).toMatchObject({ phase: 'reconnecting', sayAgain: undefined });
  const again = await connected();
  await again.back(listening);
  expect(again.line.get().sayAgain).toBe(true);
  again.line.pause();
  expect(again.line.get()).toMatchObject({ phase: 'paused', sayAgain: undefined });
  // 连接一直在，暂停后继续不算断线。
  await again.line.resume();
  again.tell(listening);
  expect(again.line.get()).toMatchObject({ phase: 'listening', sayAgain: undefined });
  await again.back(listening);
  again.line.end();
  expect(again.line.get()).toMatchObject({ phase: 'ended', sayAgain: undefined });
});

test('612.8 · 接上后马上又断：重新算时间，不会当成断开太久就挂断', async () => {
  const now = vi.spyOn(Date, 'now');
  try {
    const { line, back } = await connected();
    const start = Date.now();
    const lost = back();
    now.mockReturnValue(start + 11_000);
    await lost;
    // 还没听到现在的状态，第二次断线。
    now.mockReturnValue(start + 13_000);
    await back(listening);
    expect(line.get().phase).toBe('listening');
  } finally {
    now.mockRestore();
  }
});

test('612.8, 605.3 · 断开时说的话不补发，接回后也不自己重发', async () => {
  const { sent, tell, speak, back, lose } = await connected();
  speak();
  tell(thinking('one'));
  lose();
  speak();
  await back(...sentence('one'), listening);
  speak();
  expect(sent).toEqual([{ type: 'listen', mode: 'realtime' }, 'sound', { type: 'check', message: 'one' }, 'sound']);
});
