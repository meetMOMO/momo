import { expect, test } from 'vitest';
import type { Client } from '../src/client.ts';
import { openConversation } from '../src/conversation.ts';

// MOMO-US-611 AC 6: what counts as a new reply. The server tells a long conversation in pages of 100.
const said = (n: number, version: number) => ({
  reply_id: `${version}-${n}`,
  client_message_id: `m-${version}-${n}`,
  input: `说 ${n}`,
  reply: `答 ${n}`,
  kind: 'normal'
});
test('611.6 · 只有页面开着时来的才算新回复：很长的会话分几页读完不算，删了东西重新读也不算', async () => {
  const server = { count: 250, dataVersion: 1 };
  const client = {
    call: async (_: string, path: string) => {
      const after = Number(new URL(path, 'https://momo.test').searchParams.get('after'));
      const cursor = Math.max(after, Math.min(after + 100, server.count));
      const replies = Array.from({ length: cursor - after }, (_, i) => said(after + i + 1, server.dataVersion));
      return { replies, pending: [], cursor, more: cursor < server.count, dataVersion: server.dataVersion };
    }
  } as unknown as Client;
  const chat = openConversation(client, 'c', { read: async () => undefined, write: async () => {} });
  const news: string[] = [];
  let last = chat.get().arrived;
  // Like the page does: once for each list, whatever else changes.
  chat.subscribe(() => {
    const { arrived } = chat.get();
    if (arrived !== last) news.push(...arrived.map(({ reply }) => reply));
    last = arrived;
  });
  await chat.read();
  expect([chat.get().replies.length, news]).toEqual([250, []]);
  server.count = 252;
  await chat.read();
  chat.type('还没发');
  await chat.read();
  expect(news.splice(0)).toEqual(['答 251', '答 252']);
  Object.assign(server, { count: 180, dataVersion: 2 });
  await chat.read();
  expect([chat.get().replies.length, news]).toEqual([180, []]);
  server.count = 181;
  await chat.read();
  expect(news).toEqual(['答 181']);
});

// Nothing tells the phone that somebody wrote or took back something on the web page, so it has to look.
test('012.3 · 在很长的会话里也读得到某一条回复现在的反馈，手机上刚改过的不会被晚到的答复盖掉', async () => {
  const feedback = (note: string) =>
    ({ id: 'f', category: 'wrong_memory', appeal: false, note, improve: false }) as const;
  const there = new Map<string, object>([['1-150', feedback('网页上写的')]]);
  const asked: string[] = [];
  let wait = Promise.resolve();
  const client = {
    call: async (_: string, path: string) => {
      asked.push(path);
      const after = Number(new URL(path, 'https://momo.test').searchParams.get('after'));
      const cursor = Math.min(after + 100, 250);
      const replies = Array.from({ length: cursor - after }, (_, i) => said(after + i + 1, 1)).map(reply => ({
        ...reply,
        feedback: there.get(reply.reply_id)
      }));
      await wait;
      return { replies, pending: [], cursor, more: cursor < 250, dataVersion: 1 };
    }
  } as unknown as Client;
  const chat = openConversation(client, 'c', { read: async () => undefined, write: async () => {} });
  await chat.read();
  const shown = () => chat.get().replies.find(({ reply_id }) => reply_id === '1-150')?.feedback?.note;
  there.set('1-150', feedback('在网页上改过'));
  asked.length = 0;
  expect(await chat.rated('1-150')).toMatchObject({ note: '在网页上改过' });
  expect([shown(), asked]).toEqual(['在网页上改过', ['/conversations/c/turns?after=100']]);
  const late = Promise.withResolvers<void>();
  wait = late.promise;
  const reading = chat.rated('1-150');
  chat.rate('1-150', feedback('在手机上刚改的'));
  late.resolve();
  await reading;
  expect(shown()).toBe('在手机上刚改的');
  // Deleted meanwhile.
  await expect(chat.rated('gone')).rejects.toMatchObject({ code: 'not_found' });
});
