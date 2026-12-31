import { randomBytes } from 'node:crypto';
import { beforeEach, expect, test, vi } from 'vitest';
import { displayService } from '@meetmomo/momo-display';
import { momoFace } from '@meetmomo/momo-display/face';
import { sessionSecret } from '@meetmomo/momo-display/keys';
import { fakeDisplay, type FakeDisplay } from '@meetmomo/momo-display/testing';

// MOMO-US-627 on the phone. The system's Bluetooth and the server are stand-ins, the display keeps to the protocol.
type Listener = (event: any) => void;
const phone = vi.hoisted(() => ({
  permission: 'granted',
  answer: 'granted',
  state: 'on',
  asked: [] as string[],
  listeners: new Map<string, Set<Listener>>(),
  // What the native part does with each call, unless a test says otherwise.
  native: {} as Record<string, (...given: any[]) => unknown>,
  server: (() => {}) as (method: string, path: string, body?: any) => unknown,
  awake: [] as string[]
}));
const tell = (name: string, event: object) => {
  for (const listener of [...(phone.listeners.get(name) ?? [])]) listener(event);
};
vi.mock('../modules/bluetooth/index.ts', () => {
  const call =
    (name: string) =>
    async (...given: any[]) => {
      if (name !== 'write') phone.asked.push(name);
      return phone.native[name]?.(...given);
    };
  return {
    bluetooth: {
      ...Object.fromEntries(
        ['permission', 'ask', 'state', 'start', 'stop', 'connect', 'write', 'disconnect'].map(name => [
          name,
          call(name)
        ])
      ),
      addListener(name: string, listener: Listener) {
        const all = phone.listeners.get(name) ?? new Set();
        phone.listeners.set(name, all.add(listener));
        return { remove: () => void all.delete(listener) };
      }
    }
  };
});
vi.mock('expo', () => ({
  requireOptionalNativeModule: () => ({
    activate: async () => void phone.awake.push('on'),
    deactivate: async () => void phone.awake.push('off')
  })
}));
vi.mock('expo-crypto', () => ({ getRandomBytes: (count: number) => new Uint8Array(randomBytes(count)) }));
vi.mock('expo-localization', () => ({ getLocales: () => [{ languageCode: 'zh' }] }));
vi.mock('../src/app.ts', () => ({
  client: { call: async (...given: [string, string, any?]) => phone.server(...given) }
}));

const random = (count: number) => new Uint8Array(randomBytes(count));
const token = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0In0.c2lnbmF0dXJl';
const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

// The displays that are switched on in this room, by the key the system gives them.
function room(displays: Record<string, FakeDisplay>) {
  let wire: ReturnType<FakeDisplay['connect']> | undefined;
  const sent: string[] = [];
  Object.assign(phone.native, {
    connect(key: string) {
      wire = displays[key]!.connect();
      wire.listen({
        part: part => tell('part', { key, data: base64(part) }),
        closed: () => tell('closed', { key })
      });
    },
    write(_: string, data: string, answered: boolean) {
      sent.push(data);
      return wire!.write(new Uint8Array(Buffer.from(data, 'base64')), answered);
    },
    // Like the native part: an end that was asked for is not told.
    disconnect: () => void (wire = undefined)
  });
  return sent;
}
function server(known: object[], more: Record<string, (body: any) => unknown> = {}) {
  const calls: { path: string; body?: any }[] = [];
  phone.server = (method, path, body) => {
    calls.push({ path, body });
    if (more[path]) return more[path](body);
    if (method === 'GET' && path === '/devices') return { address: 'https://momo.test/api/device/', devices: known };
    throw new Failure('not_found', false);
  };
  return calls;
}
const load = () => import('../src/display.ts');
// The class the app itself uses, which is a new one for every test.
let Failure: (typeof import('../src/client.ts'))['Failure'];

beforeEach(async () => {
  vi.useRealTimers();
  vi.resetModules();
  ({ Failure } = await import('../src/client.ts'));
  Object.assign(phone, { permission: 'granted', answer: 'granted', state: 'on', asked: [], awake: [] });
  phone.listeners.clear();
  phone.native = {
    permission: () => phone.permission,
    ask: () => (phone.permission = phone.answer),
    state: () => phone.state
  };
  server([]);
});

test('627.1 · 打开页面什么都不做，点了搜索才问权限、才开始找，15 秒后自己停', async () => {
  phone.permission = 'undetermined';
  const { finder } = await load();
  expect(finder.view()).toEqual({ look: 'idle', nearby: [] });
  expect(phone.asked).toEqual([]);
  vi.useFakeTimers();
  phone.native.start = vi.fn();
  await finder.search();
  expect(phone.asked).toEqual(['permission', 'ask', 'state', 'start']);
  expect(phone.native.start).toHaveBeenCalledWith(displayService);
  expect(finder.view().look).toBe('searching');
  vi.advanceTimersByTime(15_000);
  expect(finder.view().look).toBe('done');
  expect(phone.asked.at(-1)).toBe('stop');
  expect(phone.listeners.get('found')?.size).toBe(0);
});

test('627.1 · 自己的圆屏按名字排在前面，别的按信号强弱排，听到第二次不会换位置', async () => {
  const { finder, named } = await load();
  await finder.search();
  tell('found', { key: 'far', name: 'MOMO146', rssi: -80, id: null });
  tell('found', { key: 'near', name: 'MOMO146', rssi: -40, id: 'aaaaaaaaaaaaaaaa' });
  tell('found', { key: 'mine', name: 'MOMO146', rssi: -90, id: '0123456789abcdef' });
  tell('found', { key: 'far', name: 'MOMO146', rssi: -20, id: 'bbbbbbbbbbbbbbbb' });
  const known = [
    { name: '客厅', display: '0123456789abcdef' },
    // Another kind of device has no number, and neither has a display that has not said its own yet.
    { name: '小智', display: null }
  ] as any;
  expect(named(finder.view().nearby, known).map(({ key, label }) => [key, label])).toEqual([
    ['mine', '客厅（你的圆屏）'],
    ['near', 'Momo 圆屏'],
    ['far', 'Momo 圆屏']
  ]);
  // Without an answer of the server nothing is called the user's own.
  expect(named(finder.view().nearby).every(({ mine }) => !mine)).toBe(true);
});

test('627.1 · 不允许、蓝牙关着、定位关着、手机没有蓝牙，各说各的办法，都不搜索', async () => {
  for (const [change, look] of [
    [{ permission: 'undetermined', answer: 'denied' }, 'denied'],
    [{ state: 'off' }, 'off'],
    [{ state: 'location' }, 'location'],
    [{ state: 'unsupported' }, 'unsupported']
  ] as const) {
    Object.assign(phone, { permission: 'granted', state: 'on', asked: [] }, change);
    const { finder, obstacles } = await load();
    await finder.search();
    expect(finder.view().look).toBe(look);
    expect(obstacles[look]).toBeTruthy();
    expect(phone.asked).not.toContain('start');
  }
  phone.state = 'on';
  phone.native.start = () => Promise.reject(new Error('Bluetooth is off'));
  const { finder } = await load();
  await finder.search();
  expect(finder.view().look).toBe('off');

  // Android does not say no: it reports it later.
  phone.native.start = () => {};
  await finder.search();
  expect(finder.view().look).toBe('searching');
  tell('failed', {});
  expect(finder.view().look).toBe('failed');
  expect(phone.listeners.get('found')?.size).toBe(0);
});

test('627.1 · 安卓的权限框会让 App 退到后台，这时不算离开；真的离开后，晚到的允许不会开始搜索', async () => {
  phone.permission = 'undetermined';
  const { finder, away, leave } = await load();
  let answer = () => {};
  phone.native.ask = () => new Promise(resolve => (answer = () => resolve('granted')));
  let search = finder.search();
  await vi.waitFor(() => expect(phone.asked).toContain('ask'));
  away();
  answer();
  await search;
  expect(finder.view().look).toBe('searching');
  away();
  expect(finder.view()).toEqual({ look: 'idle', nearby: [] });
  expect(phone.asked.at(-1)).toBe('stop');

  phone.asked = [];
  search = finder.search();
  await vi.waitFor(() => expect(phone.asked).toContain('ask'));
  leave();
  answer();
  await search;
  expect(finder.view().look).toBe('idle');
  expect(phone.asked).not.toContain('start');
});

test('627.2 · 列表里的圆屏点一下就能用；屏幕还没选过语言，就跟着 App', async () => {
  const display = fakeDisplay({ random, token });
  const sent = room({ mine: display });
  const calls = server([{ id: 'device-1', name: null, display: display.id }], {
    '/devices/device-1/secret': body => ({ secret: sessionSecret(token, display.id, body.phone, body.display) })
  });
  const { connect, setup, bond, leave } = await load();
  await connect('mine');
  // One without a name is called what the list calls it.
  expect(setup.view()).toMatchObject({ step: 'ready', device: { id: 'device-1', name: '小智设备' } });
  expect(bond(setup.view(), false)).toBe('resting');
  display.state.wifi = { state: 'online', name: 'Home' };
  display.changed();
  await vi.waitFor(() => expect(bond(setup.view(), false)).toBe('linked'));
  expect(display.state.settings.language).toBe('zh');
  expect(sent.length).toBeGreaterThan(2);
  expect(calls.map(({ path }) => path)).toEqual(['/devices', '/devices/device-1/secret']);
  leave();
  expect(phone.asked.at(-1)).toBe('disconnect');

  // Whoever chose a language keeps it.
  display.state.settings.language = 'en';
  await connect('mine');
  expect(setup.view().step).toBe('ready');
  expect(display.state.settings.language).toBe('en');
});

test('627.3 · 新圆屏：输数字、配网、绑定一路走完，Wi-Fi 密码不经过服务器，空中也看不到', async () => {
  const display = fakeDisplay({ random });
  const sent = room({ new: display });
  const known: object[] = [];
  const calls = server(known, { '/devices/tickets': () => ({ ticket: 'ab'.repeat(32), expires: '' }) });
  const { connect, enter, setup, bond, link, sentence } = await load();
  await connect('new');
  expect(setup.view()).toMatchObject({ step: 'code', open: true });
  await enter(display.code === '000000' ? '000001' : '000000');
  expect(sentence(setup.view().problem!)).toContain('数字不对');
  await enter(display.code!);
  expect(setup.view().step).toBe('ready');
  expect(display.state.settings.language).toBe('zh');
  expect(bond(setup.view(), false)).toBe('unlinked');

  expect(await link('书房', 'aliyun')).toBe(true);
  expect(calls.at(-1)).toEqual({
    path: '/devices/tickets',
    body: { name: '书房', receiver: 'aliyun', understood: true }
  });
  // It waits for the network.
  expect(bond(setup.view(), true)).toBe('ticket');
  expect(await setup.join('Home', 'not-this-one')).toBe(false);
  expect(sentence(setup.view().problem!, 'join')).toContain('密码');
  expect(await setup.join('Home', 'password')).toBe(true);
  expect(bond(setup.view(), true)).toBe('linking');
  known.push({ id: 'device-2', name: '书房', display: display.id });
  display.state.link = 'linked';
  display.changed();
  await vi.waitFor(() => expect(setup.view().device?.name).toBe('书房'));
  expect(bond(setup.view(), true)).toBe('linked');
  expect(JSON.stringify(calls)).not.toContain('not-this-one');
  const air = Buffer.concat(sent.map(part => Buffer.from(part, 'base64'))).toString('latin1');
  for (const secret of ['password', 'not-this-one', 'Home', 'abab']) expect(air).not.toContain(secret);
});

test('627.5 · 绑定的几种情形各有说法；接收录音的服务换了，要重新看说明', async () => {
  const { bond, sentence, setup, connect, enter, link } = await load();
  const at = (link: string, more: object = {}) =>
    ({ step: 'ready', open: true, state: { link, wifi: { state: 'online' } }, ...more }) as any;
  expect(bond(at('off'), false)).toBe('unlinked');
  // Linked, but not to this account as far as it knows.
  expect(bond(at('linked'), false)).toBe('taken');
  expect(bond(at('refused'), false)).toBe('taken');
  expect(bond(at('linked', { linking: 'waiting' }), true)).toBe('linking');
  // It is linked, and the server has not told its name yet.
  expect(bond(at('linked'), true)).toBe('linked');
  expect(bond(at('offline', { device: { id: '1', name: '客厅' } }), false)).toBe('offline');
  expect(bond(at('code', { linking: 'failed' }), true)).toBe('failed');
  expect(bond(at('off', { open: false }), false)).toBe('closed');

  const display = fakeDisplay({ random });
  room({ new: display });
  server([], {
    '/devices/tickets': () => {
      throw new Failure('changed', false);
    }
  });
  await connect('new');
  await enter(display.code!);
  expect(await link('书房', 'aliyun')).toBe(false);
  expect(sentence(setup.view().problem!, 'link')).toContain('接收录音的服务刚刚变了');
  expect(display.ticket).toBeUndefined();
});

test('627.6 · 装脸时屏幕不熄，传完或断开就恢复', async () => {
  const display = fakeDisplay({ random });
  room({ new: display });
  const { connect, enter, giveFace, setup } = await load();
  await connect('new');
  await enter(display.code!);
  expect(await giveFace()).toBe(true);
  expect(Buffer.compare(display.face!, momoFace())).toBe(0);
  expect(phone.awake).toEqual(['on', 'off']);
  const stop = setup.subscribe(() => (setup.view().progress ?? 0) > 0.3 && display.unplug());
  expect(await giveFace()).toBe(false);
  stop();
  expect(phone.awake).toEqual(['on', 'off', 'on', 'off']);
  expect(setup.view()).toMatchObject({ step: 'failed', problem: 'closed' });
});

test('627.8 · 连接断了会说明，再连一次不用重新找；连不上和服务器没有回应分开说', async () => {
  const display = fakeDisplay({ random });
  room({ new: display });
  const { connect, finder, setup, sentence } = await load();
  await connect('new');
  display.unplug();
  expect(setup.view()).toMatchObject({ step: 'failed', problem: 'closed' });
  await connect('new');
  expect(setup.view().step).toBe('code');

  phone.server = () => {
    throw new Failure('offline', true);
  };
  await connect('new');
  expect(sentence(setup.view().problem!)).toContain('暂时连不上 Momo 服务器');

  server([]);
  const real = phone.native.connect!;
  phone.native.connect = () => Promise.reject(new Error('The display does not answer'));
  await connect('new');
  expect(sentence(setup.view().problem!)).toContain('和圆屏的连接断了');
  // With Bluetooth off, moving closer helps nobody. It says so and offers the search.
  phone.native.connect = real;
  await connect('new');
  expect(setup.view().step).toBe('code');
  phone.state = 'off';
  display.unplug();
  await vi.waitFor(() => expect(finder.view().look).toBe('off'));
  expect(setup.view()).toEqual({ step: 'idle' });
  // A fault of this app's own is no fault of the display.
  expect(sentence(new Error('x'))).toContain('这台手机');
});

test('627.8 · 还在连接时离开就取消；旧的连接再也碰不到新的，哪怕是同一块圆屏', async () => {
  const display = fakeDisplay({ random });
  room({ new: display });
  const { connect, leave, setup, wireTo } = await load();
  const real = phone.native.connect!;
  let refuse: (error: Error) => void = () => {};
  phone.native.connect = () => new Promise((_, reject) => (refuse = reject));
  phone.native.disconnect = () => refuse(new Error('Disconnected'));
  const first = connect('new');
  await vi.waitFor(() => expect(phone.asked).toContain('connect'));
  leave();
  await first;
  expect(phone.asked.at(-1)).toBe('disconnect');
  expect(setup.view()).toEqual({ step: 'idle' });
  expect(phone.listeners.get('part')?.size).toBe(0);

  phone.native.connect = real;
  phone.native.disconnect = () => {};
  const old = await wireTo('new');
  const closed = vi.fn();
  const parts: Uint8Array[] = [];
  old.listen({ part: part => void parts.push(part), closed });
  await wireTo('new');
  // The first one was ended for the second.
  expect(closed).toHaveBeenCalledTimes(1);
  phone.asked = [];
  void old.close();
  await expect(old.write(Uint8Array.of(1), true)).rejects.toThrow('closed');
  tell('part', { key: 'new', data: base64(Uint8Array.of(1, 2)) });
  expect(parts).toEqual([]);
  expect(phone.asked).toEqual([]);
});

test('627.8 · 字节来回不变；别的连接的消息不收；没人听的时候断开，也会补上', async () => {
  phone.native.connect = () => {};
  const written: unknown[] = [];
  phone.native.write = (...given) => void written.push(given);
  const { wireTo } = await load();
  const wire = await wireTo('one');
  const all = Uint8Array.from({ length: 256 }, (_, i) => i);
  await wire.write(all, false);
  expect(written).toEqual([['one', base64(all), false]]);
  const parts: Uint8Array[] = [];
  const closed = vi.fn();
  wire.listen({ part: part => void parts.push(part), closed });
  tell('part', { key: 'one', data: base64(all) });
  tell('part', { key: 'other', data: base64(all) });
  tell('closed', { key: 'other' });
  expect(parts).toEqual([all]);
  expect(closed).not.toHaveBeenCalled();

  const next = await wireTo('one');
  tell('closed', { key: 'one' });
  next.listen({ part: () => {}, closed });
  expect(closed).toHaveBeenCalledTimes(2);
});
