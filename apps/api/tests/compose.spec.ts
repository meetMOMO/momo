import { Hono } from 'hono';
import { afterEach, expect, test, vi } from 'vitest';
import type { Engine } from '../dist/chat/engine.js';
import { composeApi } from '../dist/compose.js';
import { loadConfig } from '../dist/config.js';

// What the composition root gives each engine, without a database or a network. The runner is the last thing an engine
// is handed to, so it is where the test sees the finished one.
const engines = vi.hoisted((): Engine[] => []);
vi.mock('../dist/chat/engine.js', async original => ({
  ...(await original<object>()),
  startRunner: (engine: Engine) => {
    engines.push(engine);
    return { wake() {}, async stop() {} };
  }
}));
afterEach(() => {
  engines.length = 0;
  vi.unstubAllGlobals();
});

async function compose(env: NodeJS.ProcessEnv) {
  const offline = vi.fn(async () => Promise.reject(new Error('offline')));
  vi.stubGlobal('fetch', offline);
  const db: any = { execute: offline, transaction: offline };
  const composed = composeApi(
    new Hono(),
    db,
    loadConfig({ DATABASE_URL: 'postgres://momo_api@postgres/momo', ...env })
  );
  await composed.stop();
  return engines.map(({ hosted, historyTurns, historyChars }) => ({ hosted: !!hosted, historyTurns, historyChars }));
}

test('016 · 服务器版带最近 20 轮、12000 字', async () => {
  const server = {
    MOMO_PROFILE: 'server',
    MOMO_SESSION_KEY: 'k'.repeat(32),
    MOMO_REPLY_BASE_URL: 'https://models.example/v1',
    MOMO_REPLY_API_KEY: 'reply-secret',
    MOMO_REPLY_MODEL: 'reply-model',
    MOMO_SAFETY_PROVIDER: 'off'
  };
  expect(await compose(server)).toEqual([{ hosted: true, historyTurns: 20, historyChars: 12000 }]);
});

test('016.7 · 本机版和模拟聊天仍是 8 轮、4000 字', async () => {
  const near = { hosted: false, historyTurns: 8, historyChars: 4000 };
  expect(await compose({ MOMO_SYNTHETIC: 'true', MOMO_LOCAL_PROJECT: 'momo' })).toEqual([near, near]);
});
