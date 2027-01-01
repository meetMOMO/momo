import { Hono } from 'hono';
import { afterEach, expect, test, vi } from 'vitest';
import { signupNoticeVersion } from '@meetmomo/momo-contract';
import { captureLog } from '@meetmomo/momo-probe/log';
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

async function compose(env: NodeJS.ProcessEnv, meanwhile?: (asked: string[]) => Promise<void>) {
  const asked: string[] = [];
  const offline = vi.fn(async (query: unknown) => {
    asked.push(JSON.stringify(query));
    throw new Error('offline');
  });
  vi.stubGlobal('fetch', offline);
  const db: any = { execute: offline, transaction: offline };
  const composed = composeApi(
    new Hono(),
    db,
    loadConfig({ DATABASE_URL: 'postgres://momo_api@postgres/momo', ...env })
  );
  await meanwhile?.(asked);
  await composed.stop();
  return engines.map(({ hosted, historyTurns, historyChars }) => ({ hosted: !!hosted, historyTurns, historyChars }));
}
const server = {
  MOMO_PROFILE: 'server',
  MOMO_SESSION_KEY: 'k'.repeat(32),
  MOMO_REPLY_BASE_URL: 'https://models.example/v1',
  MOMO_REPLY_API_KEY: 'reply-secret',
  MOMO_REPLY_MODEL: 'reply-model',
  MOMO_SAFETY_PROVIDER: 'off'
};

test('016 · 服务器版带最近 20 轮、12000 字', async () => {
  expect(await compose(server)).toEqual([{ hosted: true, historyTurns: 20, historyChars: 12000 }]);
});

test('016.7 · 本机版和模拟聊天仍是 8 轮、4000 字', async () => {
  const near = { hosted: false, historyTurns: 8, historyChars: 4000 };
  expect(await compose({ MOMO_SYNTHETIC: 'true', MOMO_LOCAL_PROJECT: 'momo' })).toEqual([near, near]);
});

test('412.4 · 没有人发消息，服务器版也每半分钟看一次在用的供应商能不能用', async () => {
  const loud = captureLog(() => {});
  vi.useFakeTimers();
  try {
    await compose(server, async asked => {
      const looks = () => asked.filter(query => query.includes('provider_revision')).length;
      await vi.advanceTimersByTimeAsync(29_000);
      expect(looks()).toBe(0);
      // The database is away. The next look comes all the same.
      await vi.advanceTimersByTimeAsync(61_000);
      expect(looks()).toBe(3);
    });
  } finally {
    vi.useRealTimers();
    loud();
  }
});

test('404 · 没登录也问得到这台服务器的备案号，没填就没有这一项', async () => {
  const away = async () => {
    throw new Error('offline');
  };
  vi.stubGlobal('fetch', away);
  const db: any = { execute: async () => ({ rows: [{ staff: false }] }), transaction: away };
  const loud = captureLog(() => {});
  const notice = async (more: NodeJS.ProcessEnv) => {
    const app = new Hono();
    const env = { DATABASE_URL: 'postgres://momo_api@postgres/momo', ...server, ...more };
    const composed = composeApi(app, db, loadConfig(env));
    const answer = await app.request('/api/local/notice');
    await composed.stop();
    return [answer.status, await answer.json()];
  };
  try {
    expect(await notice({})).toEqual([200, { version: signupNoticeVersion, staff: false }]);
    expect(await notice({ MOMO_ICP_FILING: '京ICP备00000000号-1' })).toEqual([
      200,
      { version: signupNoticeVersion, staff: false, filing: { icp: '京ICP备00000000号-1' } }
    ]);
  } finally {
    loud();
  }
});
