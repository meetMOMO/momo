import { afterEach, expect, it, vi } from 'vitest';
import { ollamaPicker, pickMemories, type MemoryPicker } from '../dist/index.js';

// MOMO-US-118 · one short request to the operator's own Ollama, and a fault that carries nothing.
afterEach(() => vi.unstubAllGlobals());
const entries = [
  { key: 'event:a', title: '参加面试', date: '2026-12-25' },
  { key: 'note:b', title: '我喝豆浆要加盐' }
] as const;
const said = '明天要见 HR，好紧张';
const picker = (pick: MemoryPicker['pick']): MemoryPicker => ({ version: 'test', pick });

it('sends the list to that address only, and shares the loaded model and its context', async () => {
  const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () =>
    Response.json({ message: { content: '{"about":"面试","numbers":[1]}' } })
  );
  vi.stubGlobal('fetch', fetch);
  const shared = ollamaPicker('http://127.0.0.1:11434', 'qwen3:8b', 'qwen3:8b', -1);
  expect(await pickMemories(shared, said, entries, 1000)).toMatchObject({ keys: ['event:a'] });
  const [url, init] = fetch.mock.calls[0]!;
  expect(url).toBe('http://127.0.0.1:11434/api/chat');
  expect(init.redirect).toBe('error');
  const body = JSON.parse(String(init.body));
  expect(body).toMatchObject({ model: 'qwen3:8b', stream: false, think: false, keep_alive: -1 });
  expect(body.options).toMatchObject({ num_ctx: 8192, temperature: 0 });
  expect(body.messages.at(-1).content).toContain('1. 参加面试（2026-12-25）\n2. 我喝豆浆要加盐');
});
it('is not asked without a picker, a list or anything to look for', async () => {
  const pick = vi.fn(async () => ({ numbers: [1] }));
  expect(await pickMemories(undefined, said, entries, 1000)).toBe(undefined);
  expect(await pickMemories(picker(pick), said, [], 1000)).toBe(undefined);
  expect(await pickMemories(picker(pick), '嗯嗯', entries, 1000)).toBe(undefined);
  expect(pick).not.toHaveBeenCalled();
});
it('names each fault and never throws or waits past its time', async () => {
  const run = (pick: MemoryPicker['pick'], ms = 1000) => pickMemories(picker(pick), said, entries, ms);
  expect(await run(() => new Promise(() => {}), 20)).toMatchObject({ keys: [], fault: 'timeout' });
  expect(await run(async () => Promise.reject(new Error('down')))).toMatchObject({ keys: [], fault: 'error' });
  expect(await run(async () => 'first one')).toMatchObject({ keys: [], fault: 'invalid' });
  expect(await run(async () => ({ numbers: [2, 9] }))).toMatchObject({ keys: ['note:b'], fault: 'unlisted' });
  vi.stubGlobal('fetch', async () => new Response('busy', { status: 503 }));
  expect(await pickMemories(ollamaPicker('http://127.0.0.1:1', 'm'), said, entries, 1000)).toMatchObject({
    keys: [],
    fault: 'error'
  });
});
