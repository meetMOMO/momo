import { beforeEach, expect, test, vi } from 'vitest';
import { appCopy } from '../src/copy.ts';

// MOMO-US-609: what the phone does for the watch. The watch, its answers and the server are stand-ins.
const fake = vi.hoisted(() => ({
  reachable: true,
  sent: [] as Record<string, string>[],
  answer: (() => Promise.resolve({})) as () => Promise<{ problem?: string }>,
  asked: [] as string[],
  refusal: undefined as Error | undefined
}));
vi.mock('../modules/watch/index.ts', () => ({
  watch: {
    state: async () => ({ paired: true, installed: true, reachable: fake.reachable, reported: {} }),
    send: (message: Record<string, string>) => (fake.sent.push(message), fake.answer())
  }
}));
vi.mock('../src/app.ts', () => ({
  withWatch: true,
  client: {
    server: 'https://momo.test',
    user: async () => 'local:xiaoyu',
    call: async (method: string, path: string) => {
      fake.asked.push(`${method} ${path}`);
      if (fake.refusal) throw fake.refusal;
    },
    handoff: async () => {
      fake.asked.push('handoff');
      if (fake.refusal) throw fake.refusal;
      return 'c0de';
    }
  }
}));
const { signInWatch, signOutWatch, standing } = await import('../src/watch.ts');
const { Failure } = await import('../src/client.ts');

beforeEach(() => {
  vi.useRealTimers();
  Object.assign(fake, { reachable: true, sent: [], asked: [], refusal: undefined, answer: async () => ({}) });
});
const state = (reported: object, installed = true) => ({ paired: true, installed, reachable: true, reported });
const login = (id: string) => ({
  id,
  client: 'ios' as const,
  name: 'Apple Watch',
  created_at: '',
  last_used: '',
  current: false
});
const code = (work: Promise<unknown>) =>
  work.then(
    () => undefined,
    (error: { code: string }) => error.code
  );

test('609.2 · 手表开着才要码，连同账号和服务器地址交给手表；令牌不经过手表', async () => {
  await signInWatch();
  expect(fake.asked).toEqual(['handoff']);
  expect(fake.sent).toEqual([{ do: 'sign_in', code: 'c0de', user: 'local:xiaoyu', server: 'https://momo.test' }]);
  fake.reachable = false;
  expect(await code(signInWatch())).toBe('watch_away');
  expect(fake.asked.length).toBe(1);
});

test('609.7 · 手表那边没成功，每一种都说得出原因，不会怪到手机头上', async () => {
  for (const [problem, expected] of [
    ['away', 'watch_away'],
    ['offline', 'watch_offline'],
    ['other_server', 'watch_other_server'],
    ['app_outdated', 'watch_app_outdated'],
    ['too_many', 'watch_too_many'],
    ['handoff_refused', 'watch_failed'],
    ['device', 'watch_failed']
  ]) {
    fake.answer = async () => ({ problem });
    expect(await code(signInWatch()), problem).toBe(expected);
    for (const { watch } of Object.values(appCopy)) expect(watch.failures).toHaveProperty(expected);
  }
  // This one is the phone's own.
  fake.refusal = new Failure('offline', true);
  expect(await code(signInWatch())).toBe('offline');
  // The server is older than this app. Nothing was deleted, whatever it says.
  fake.refusal = new Failure('not_found', false);
  expect(await code(signInWatch())).toBe('watch_server_outdated');
});

test('609.7 · 手表一直不回答，半分钟后告诉用户去看手表，不会一直转圈', async () => {
  vi.useFakeTimers();
  fake.answer = () => new Promise(() => {});
  const waiting = code(signInWatch());
  await vi.advanceTimersByTimeAsync(30_000);
  expect(await waiting).toBe('watch_silent');
});

test('609.6 · 退出手表：先在服务器上停掉，再告诉手表；手表不在、登录早就没了也算成功', async () => {
  const mine = state({ user: 'local:xiaoyu', login: 'l1' });
  await signOutWatch(mine);
  expect(fake.asked).toEqual(['DELETE /sessions/l1']);
  expect(fake.sent).toEqual([{ do: 'sign_out', login: 'l1' }]);
  fake.answer = async () => ({ problem: 'away' });
  await signOutWatch(mine);
  fake.refusal = new Failure('not_found', false);
  await signOutWatch(mine);
  // Without the server nothing was stopped, and the watch is not told that it was.
  fake.sent = [];
  fake.refusal = new Failure('offline', true);
  expect(await code(signOutWatch(mine))).toBe('offline');
  expect(fake.sent).toEqual([]);
});

test('609.6 · 手表上是另一个账号，或者不知道是哪一次登录：只能请手表自己退出，没退成要说', async () => {
  for (const reported of [{ user: 'local:laowang', login: 'l2' }, { user: 'local:xiaoyu' }]) {
    fake.answer = async () => ({});
    await signOutWatch(state(reported));
    fake.answer = async () => ({ problem: 'away' });
    expect(await code(signOutWatch(state(reported)))).toBe('watch_away');
  }
  expect(fake.asked).toEqual([]);
});

test('609.6 · 手表说的可能是旧的，登录还在不在看服务器', () => {
  const mine = { user: 'local:xiaoyu', login: 'l1' };
  const logins = [login('phone'), login('l1')];
  expect(standing(state({}, false), 'local:xiaoyu', logins)).toBe('missing');
  expect(standing(state({ version: '0.1.0' }), 'local:xiaoyu', logins)).toBe('signed_out');
  expect(standing(state(mine), 'local:xiaoyu', logins)).toBe('signed_in');
  expect(standing(state(mine), 'local:xiaoyu', [login('phone')])).toBe('signed_out');
  expect(standing(state(mine), 'local:laowang', logins)).toBe('other');
});
