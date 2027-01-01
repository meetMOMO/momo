import { expect, test, vi } from 'vitest';
import type { Client } from '../src/client.ts';
import { openLine, type Dial, type Sound } from '../src/line.ts';

// MOMO-US-612: a call whose connection was lost, without a server. The rest of a call is in server.integration.ts.
test('612.8 · 会话超过 100 轮时断网再接回，断开时答好的一句也看得到，找到就不再往下读', async () => {
  const turns = Array.from({ length: 350 }, (_, i) => ({
    client_message_id: `m-${i + 1}`,
    input: `说 ${i + 1}`,
    reply: `答 ${i + 1}`
  }));
  const asked: string[] = [];
  const client = {
    server: 'https://momo.test',
    headers: async () => ({}),
    call: async (_: string, path: string) => {
      asked.push(path);
      const after = Number(new URL(path, 'https://momo.test').searchParams.get('after'));
      return { replies: turns.slice(after, after + 100), cursor: after + 100, more: after + 100 < turns.length };
    }
  } as unknown as Client;
  const sockets: ReturnType<Dial>[] = [];
  const dial: Dial = () => {
    const socket = { readyState: 1, send: () => {}, close: () => {} } as unknown as ReturnType<Dial>;
    sockets.push(socket);
    return socket;
  };
  const tell = (message: object) => sockets.at(-1)!.onmessage!({ data: JSON.stringify(message) });
  const nothing = async () => {};
  const sound: Sound = {
    start: nothing,
    play: () => {},
    flush: () => {},
    pause: nothing,
    resume: nothing,
    stop: nothing,
    // Coming back is at once. Whether the network is silent is not asked here.
    wait: ms => (ms > 1000 ? new Promise(() => {}) : Promise.resolve())
  };
  const line = openLine(client, dial, sound, { conversation: 'c' });
  await line.start();
  tell({ type: 'ready', call: 'call' });
  tell({ type: 'state', state: 'thinking', message: 'm-250' });
  sockets.at(-1)!.onclose!();
  await vi.waitFor(() => expect(sockets).toHaveLength(2));
  tell({ type: 'ready', call: 'call', resumed: true });
  tell({ type: 'checked', message: 'm-250', state: 'stored', conversation: 'c' });
  await vi.waitFor(() => expect(line.get()).toMatchObject({ phase: 'listening', heard: '说 250', said: '答 250' }));
  expect(asked).toEqual([0, 100, 200].map(after => `/conversations/c/turns?after=${after}`));
});
