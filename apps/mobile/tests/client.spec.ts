import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { apiClient, Failure, type Fetch } from '../src/client.ts';
import { crashReport as crashSchema } from '@meetmomo/momo-contract/api';
import { crashReport } from '../src/crash.ts';
import { eventReader } from '../src/events.ts';

// MOMO-US-611 AC 2, 7: tokens and failures, without a server.
const at = Date.parse('2026-12-24T00:00:00Z');
const pair = (n: number, minutes = 15) => ({
  user: 'local:a',
  access: `access-${n}`,
  accessExpires: new Date(at + minutes * 60_000).toISOString(),
  refresh: `refresh-${n}`,
  refreshExpires: new Date(at + 7 * 86_400_000).toISOString()
});
const json = (status: number, body: object = {}) => Response.json(body, { status });
function setup(
  answer: (path: string, token: string | null, body: any) => Response | Promise<Response>,
  first = pair(1)
) {
  let stored: ReturnType<typeof pair> | undefined = first;
  const calls: string[] = [];
  const ended = vi.fn();
  const fetch: Fetch = async (url, { method, headers, body }) => {
    const path = url.replace('https://momo.test/api/v1', '');
    const token = headers.Authorization?.replace('Bearer ', '') ?? null;
    calls.push(`${method} ${path} ${token ?? '-'}`);
    expect(headers['X-Momo-App']).toBe('ios/1.0.0');
    return answer(path, token, body && JSON.parse(body));
  };
  const client = apiClient({
    server: 'https://momo.test',
    app: 'ios/1.0.0',
    fetch,
    vault: { read: async () => stored, write: async tokens => void (stored = tokens as typeof stored) },
    now: () => at,
    ended
  });
  return { client, calls, ended, stored: () => stored };
}
const failure = (work: Promise<unknown>) =>
  work.then(
    () => undefined,
    (error: Failure) => [error.code, error.retry]
  );

test('令牌过期时只换一次，同时进行的请求共用新的那对', async () => {
  const { client, calls, stored } = setup((path, token) => {
    if (path === '/login/refresh') return json(200, pair(2));
    return token === 'access-2' ? json(200, { ok: true }) : json(401, { error: 'signed_out', retry: false });
  });
  await Promise.all(['/a', '/b', '/c'].map(path => client.call('GET', path)));
  expect(calls.filter(call => call.includes('refresh'))).toHaveLength(1);
  expect(stored()).toEqual(pair(2));
});

test('快到期就先换好，再发请求', async () => {
  const { client, calls } = setup(path => json(200, path === '/login/refresh' ? pair(2) : {}), pair(1, 0.5));
  await client.call('GET', '/a');
  expect(calls).toEqual(['POST /login/refresh -', 'GET /a access-2']);
});

test('换令牌时断网：不算退出登录，下次再试', async () => {
  let down = true;
  const { client, ended, stored } = setup(
    path => {
      if (path === '/login/refresh' && down) throw new TypeError('Network request failed');
      return json(200, path === '/login/refresh' ? pair(2) : {});
    },
    pair(1, 0)
  );
  expect(await failure(client.call('GET', '/a'))).toEqual(['offline', true]);
  expect(stored()).toEqual(pair(1, 0));
  down = false;
  await client.call('GET', '/a');
  expect(ended).not.toHaveBeenCalled();
});

test('登录在别处停用：清掉令牌，只通知一次', async () => {
  const { client, ended, stored } = setup(() => json(401, { error: 'signed_out', retry: false }));
  const results = await Promise.all(['/a', '/b'].map(path => failure(client.call('GET', path))));
  expect(results).toEqual([
    ['signed_out', false],
    ['signed_out', false]
  ]);
  expect(stored()).toBeUndefined();
  expect(ended.mock.calls).toEqual([['signed_out']]);
});

test('版本过低、连不上、中间有别的东西应答，说法不同', async () => {
  const old = setup(() => json(426, { error: 'app_outdated', retry: false }));
  expect(await failure(old.client.call('GET', '/a'))).toEqual(['app_outdated', false]);
  expect(old.ended.mock.calls).toEqual([['app_outdated']]);
  expect(old.stored()).toEqual(pair(1));
  const hotel = setup(() => new Response('<html>', { status: 511 }));
  expect(await failure(hotel.client.call('GET', '/a'))).toEqual(['busy', true]);
  const later = setup(() => json(418, { error: 'something_new', retry: true }));
  expect(await failure(later.client.call('GET', '/a'))).toEqual(['something_new', true]);
});

test('没有网也能退出', async () => {
  const { client, stored } = setup(() => {
    throw new TypeError('Network request failed');
  });
  await client.logout();
  expect(stored()).toBeUndefined();
});

test('事件被拆成几段到达也读得对', () => {
  const told: string[] = [];
  const read = eventReader((event, data) => told.push(`${event} ${data}`));
  for (const piece of ['event: cha', 'nge\ndata: {"revision":1}\n', '\nevent: account\ndata: {}\n\nev']) read(piece);
  expect(told).toEqual(['change {"revision":1}', 'account {}']);
});

test('崩溃报告里没有报错的文字，只有位置', () => {
  const error = new TypeError('找不到「我住在成都」\n    at 我住在成都 (secret.js:1:1)');
  error.stack = `TypeError: ${error.message}
    at send (address at /var/containers/Bundle/Application/0A/Momo.app/main.jsbundle:1:20481)
    at anonymous (native)
    at Object.<anonymous> (address at index.android.bundle:1:7)
    at address at /data/main.jsbundle:1:99`;
  const report = crashReport(error, { app: 'ios/1.0.0', system: 'ios 27.1', phone: 'iPhone18,1（小雨的）' });
  expect(report).toMatchObject({
    error: 'TypeError',
    phone: 'iPhone18,1',
    frames: [
      'send main.jsbundle:1:20481',
      'Object.<anonymous> index.android.bundle:1:7',
      '<anonymous> main.jsbundle:1:99'
    ]
  });
  expect(crashSchema.parse(report)).toEqual(report);
  expect(JSON.stringify(report)).not.toMatch(/成都|secret|小雨/);
  expect(crashSchema.parse(crashReport('坏了', { app: 'android/1.0.0', system: '', phone: '' })).frames).toEqual([]);
});

beforeEach(() => void vi.useRealTimers());
afterEach(() => void vi.useRealTimers());
