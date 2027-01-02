import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { apiClient, Failure, type Fetch } from '../src/client.ts';
import { crashReport as crashSchema } from '@meetmomo/momo-contract/api';
import { crashReport } from '../src/crash.ts';
import { eventReader, follow } from '../src/events.ts';

// MOMO-US-611 AC 2, 7: tokens and failures, without a server.
const at = Date.parse('2026-12-24T00:00:00Z');
const pair = (n: number, minutes = 15) => ({
  user: 'local:a',
  login: 'login',
  access: `access-${n}`,
  accessExpires: new Date(at + minutes * 60_000).toISOString(),
  refresh: `refresh-${n}`,
  refreshExpires: new Date(at + 7 * 86_400_000).toISOString()
});
const json = (status: number, body: object = {}) => Response.json(body, { status });
function setup(
  answer: (path: string, token: string | null, body: any) => Response | Promise<Response>,
  first = pair(1),
  storing?: Promise<void>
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
    vault: {
      read: async () => stored,
      write: async tokens => {
        await storing;
        stored = tokens as typeof stored;
      }
    },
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

test('旧版 App 存的令牌没有登录编号，换到有编号的以后，同时进行的请求照样用新的', async () => {
  const late = Promise.withResolvers<Response>();
  const old = { ...pair(1), login: undefined };
  const { client, ended } = setup(
    (path, token) => {
      if (path === '/login/refresh') return json(200, pair(2));
      if (token === 'access-2') return json(200, { ok: true });
      return path === '/slow' ? late.promise : json(401, { error: 'signed_out', retry: false });
    },
    old as unknown as ReturnType<typeof pair>
  );
  const slow = client.call('GET', '/slow');
  await client.call('GET', '/a');
  late.resolve(json(401, { error: 'signed_out', retry: false }));
  expect(await slow).toEqual({ ok: true });
  expect(ended).not.toHaveBeenCalled();
});

test('快到期就先换好，再发请求', async () => {
  const { client, calls } = setup(path => json(200, path === '/login/refresh' ? pair(2) : {}), pair(1, 0.5));
  await client.call('GET', '/a');
  expect(calls).toEqual(['POST /login/refresh -', 'GET /a access-2']);
});

// Used first, the pair before would be over. Should the app die then, the phone is left with a pair nobody accepts.
test('611.3 · 换到的新令牌先存好再用，还没存好时别的请求也不拿它去问', async () => {
  const storing = Promise.withResolvers<void>();
  const { client, calls, stored } = setup(
    path => json(200, path === '/login/refresh' ? pair(2) : {}),
    pair(1, 0.5),
    storing.promise
  );
  const first = client.call('GET', '/a');
  await vi.waitFor(() => expect(calls).toEqual(['POST /login/refresh -']));
  // Long enough for the answer to arrive and for the writing to begin.
  await new Promise(resolve => setTimeout(resolve, 20));
  const second = client.call('GET', '/b');
  await new Promise(resolve => setTimeout(resolve, 20));
  expect([calls, stored()]).toEqual([['POST /login/refresh -'], pair(1, 0.5)]);
  storing.resolve();
  await Promise.all([first, second]);
  expect(stored()).toEqual(pair(2));
  expect(calls.slice(1).sort()).toEqual(['GET /a access-2', 'GET /b access-2']);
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

test('609.2 · 要码时先换一次令牌，再用新的去要；码到手之前，换到的那对已经存好', async () => {
  const { client, calls, stored } = setup((path, token, body) => {
    if (path === '/login/refresh') return json(200, pair(Number(body.refresh.split('-')[1]) + 1));
    if (path === '/sessions/handoff')
      return body.refresh === 'refresh-2'
        ? json(201, { code: 'c0de', tokens: pair(3) })
        : json(409, { error: 'changed' });
    return json(200, { token });
  });
  // Another request at the same time does not exchange a second time.
  const [code] = await Promise.all([client.handoff(), client.call('GET', '/a')]);
  expect(code).toBe('c0de');
  expect(calls.filter(call => call.startsWith('POST'))).toEqual(['POST /login/refresh -', 'POST /sessions/handoff -']);
  expect(stored()).toEqual(pair(3));
  expect(await client.call('GET', '/b')).toEqual({ token: 'access-3' });
});

test('609.2 · 要码的答复丢了：手机还在登录，再要一次就好；登录已经停掉时才退出', async () => {
  let gone: 'lost' | 'stopped' | undefined = 'lost';
  let newest = 1;
  const { client, ended, stored } = setup((path, _, body) => {
    const asked = Number(body.refresh.split('-')[1]);
    if (gone === 'stopped') return json(401, { error: 'signed_out', retry: false });
    if (path === '/login/refresh') return json(200, pair((newest = asked === newest ? newest + 1 : newest)));
    expect(asked).toBe(newest);
    newest++;
    if (gone) throw new TypeError('Network request failed');
    return json(201, { code: 'c0de', tokens: pair(newest) });
  });
  for (let i = 0; i < 3; i++) expect(await failure(client.handoff())).toEqual(['offline', true]);
  expect(ended).not.toHaveBeenCalled();
  gone = undefined;
  expect(await client.handoff()).toBe('c0de');
  expect(stored()).toEqual(pair(newest));
  gone = 'stopped';
  expect(await failure(client.handoff())).toEqual(['signed_out', false]);
  expect([ended.mock.calls, stored()]).toEqual([[['signed_out']], undefined]);
});

test('没有网也能退出', async () => {
  const { client, stored } = setup(() => {
    throw new TypeError('Network request failed');
  });
  expect(await client.logout()).toBe(false);
  expect(stored()).toBeUndefined();
});
test('615 · 退出时说得出服务器有没有确认；已经停掉的也算确认', async () => {
  for (const [answer, heard] of [
    [() => new Response(null, { status: 204 }), true],
    [() => json(401, { error: 'signed_out', retry: false }), true],
    [() => json(503, { error: 'busy', retry: true }), false],
    [() => new Response('<html>酒店的登录页</html>', { status: 511 }), false]
  ] as const) {
    const { client, stored } = setup(answer);
    expect(await client.logout()).toBe(heard);
    expect(stored()).toBeUndefined();
  }
});
test('611.3 · 退出时等服务器答复，令牌已经不在手机上，这时换到的新令牌也不再存', async () => {
  const held = Promise.withResolvers<Response>();
  const { client, calls, stored } = setup(
    path => (path === '/login/refresh' ? json(200, pair(2)) : held.promise),
    pair(1, 0)
  );
  const left = client.logout();
  await vi.waitFor(() => expect(calls).toEqual(['POST /login/refresh -', 'POST /logout access-2']));
  expect(stored()).toBeUndefined();
  held.resolve(new Response(null, { status: 204 }));
  expect(await left).toBe(true);
  expect(stored()).toBeUndefined();

  // Another page asks for a new pair while the phone is leaving, and gets it after the server has answered the leaving.
  const late = Promise.withResolvers<Response>();
  const second = setup((path, token) =>
    path === '/login/refresh'
      ? late.promise
      : path === '/logout'
        ? held.promise.then(() => new Response(null, { status: 204 }))
        : token === 'access-2'
          ? json(200)
          : json(401, { error: 'signed_out', retry: false })
  );
  const leaving = second.client.logout();
  const asked = failure(second.client.call('GET', '/conversations'));
  await vi.waitFor(() => expect(second.calls).toContain('POST /login/refresh -'));
  late.resolve(json(200, pair(2)));
  expect(await leaving).toBe(true);
  await asked;
  expect([second.stored(), await second.client.user()]).toEqual([undefined, undefined]);
});
test('615 · 前一个登录问的事，答复来时已经换人登录：不拿后来的人的令牌再问，也不让他退出', async () => {
  const other = { ...pair(7), user: 'local:b', login: 'other' };
  for (const ask of ['logout', 'call'] as const) {
    const held = Promise.withResolvers<Response>();
    const { client, calls, ended, stored } = setup(path =>
      path === '/login' ? json(200, other) : held.promise.then(() => json(401, { error: 'signed_out', retry: false }))
    );
    const asked = ask === 'logout' ? client.logout() : failure(client.call('DELETE', '/a'));
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    await client.enter('/login', {});
    held.resolve(json(401));
    expect(await asked).toEqual(ask === 'logout' ? true : ['signed_out', false]);
    expect(calls.filter(call => /access-7|refresh/.test(call))).toEqual([]);
    expect([stored(), await client.user(), ended.mock.calls]).toEqual([other, 'local:b', []]);
  }
  // The exchange of the login before fails after that one is over.
  const late = Promise.withResolvers<Response>();
  const { client, calls, ended, stored } = setup(
    path => (path === '/login' ? json(200, other) : late.promise),
    pair(1, 0)
  );
  const asked = failure(client.call('GET', '/a'));
  await vi.waitFor(() => expect(calls).toHaveLength(1));
  await client.enter('/login', {});
  late.resolve(json(401, { error: 'signed_out', retry: false }));
  expect(await asked).toEqual(['signed_out', false]);
  expect([stored(), ended.mock.calls]).toEqual([other, []]);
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

// MOMO-US-611 AC 7: Wi-Fi that is connected and passes nothing.
const silent: Fetch = (_, { signal }) =>
  new Promise((_, reject) => signal!.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
const stuck = (fetch: Fetch) => {
  let stored: ReturnType<typeof pair> | undefined = pair(1);
  const client = apiClient({
    server: 'https://momo.test',
    app: 'ios/1.0.0',
    fetch,
    vault: { read: async () => stored, write: async tokens => void (stored = tokens as typeof stored) },
    now: () => at,
    ended: vi.fn()
  });
  return { client, stored: () => stored };
};
test('连着网但什么都不通：20 秒后说没有网络，也能退出登录', async () => {
  vi.useFakeTimers();
  const { client, stored } = stuck(silent);
  const sent = failure(client.call('POST', '/a', {}));
  await vi.advanceTimersByTimeAsync(20_000);
  expect(await sent).toEqual(['offline', true]);
  const left = client.logout();
  await vi.advanceTimersByTimeAsync(20_000);
  await left;
  expect(stored()).toBeUndefined();
});

test('更新的连接 40 秒没有动静就重连，平时一直开着', async () => {
  vi.useFakeTimers();
  const streams: ReadableStreamDefaultController<Uint8Array>[] = [];
  const { client } = stuck(async (_, { signal }) => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        streams.push(controller);
        signal!.addEventListener('abort', () => controller.error(new Error('aborted')), { once: true });
      }
    });
    return new Response(body);
  });
  const online = vi.fn();
  const failed = vi.fn();
  const stop = follow(client, '/events', { news: () => {}, online, failed });
  await vi.advanceTimersByTimeAsync(0);
  const write = (text: string) => streams.at(-1)!.enqueue(new TextEncoder().encode(text));
  write('event: change\ndata: {"revision":1}\n\n');
  for (let i = 0; i < 6; i++) {
    await vi.advanceTimersByTimeAsync(15_000);
    write(': \n\n');
  }
  await vi.advanceTimersByTimeAsync(39_000);
  expect(streams).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(2000);
  expect(online.mock.calls).toEqual([[true], [false]]);
  expect(streams).toHaveLength(2);
  stop();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(streams).toHaveLength(2);
  expect(failed).not.toHaveBeenCalled();
});
