import { randomBytes } from 'node:crypto';
import { expect, test, vi } from 'vitest';
import { displaySetup, shownSettings, type Account } from '../src/index.ts';
import { sessionSecret } from '../src/keys.ts';
import { fakeDisplay, type FakeDisplay } from '../src/testing.ts';

const random = (count: number) => new Uint8Array(randomBytes(count));
const token = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0In0.c2lnbmF0dXJl';
const ticket = 'ab'.repeat(32);

function home({ display, mine = false, open = true }: { display: FakeDisplay; mine?: boolean; open?: boolean }) {
  const known = mine ? [{ id: 'device-1', name: '客厅', display: display.id }] : [];
  const account: Account = {
    devices: async () => ({ open, known }),
    secret: async (_, { phone, display: theirs }) => sessionSecret(token, display.id, phone, theirs),
    ticket: vi.fn(async () => ticket)
  };
  const setup = displaySetup(account, random);
  return { setup, account, known, connect: () => setup.connect(async () => display.connect()) };
}

test('627.2 · 列表里的圆屏连上就能用', async () => {
  const display = fakeDisplay({ random, token });
  const { setup, connect } = home({ display, mine: true });
  await connect();
  expect(setup.view()).toMatchObject({ step: 'ready', device: { name: '客厅' }, state: { link: 'linked' } });
  expect(display.code).toBeUndefined();
  await setup.change({ volume: 2 });
  expect(setup.view().state?.settings.volume).toBe(2);
  setup.close();
  expect(setup.view()).toEqual({ step: 'idle' });
});

test('627.3 · 新圆屏输一次数字，绑定、配网一路走完', async () => {
  const display = fakeDisplay({ random });
  const { setup, connect, account, known } = home({ display });
  await connect();
  expect(setup.view()).toMatchObject({ step: 'code', open: true });
  await setup.enter(display.code === '000000' ? '000001' : '000000');
  expect(setup.view()).toMatchObject({ step: 'code', problem: 'code' });
  await setup.enter(display.code!);
  expect(setup.view()).toMatchObject({ step: 'ready' });
  expect(await setup.link('书房')).toBe(true);
  expect(account.ticket).toHaveBeenCalledWith('书房');
  expect(display.ticket).toBe(ticket);
  expect(setup.view().linking).toBe('waiting');
  await setup.scan();
  expect(setup.view().networks).toContain('咖啡馆');
  expect(await setup.join('咖啡馆', 'wrong')).toBe(false);
  expect(setup.view().problem).toBe('rejected');
  expect(await setup.join('咖啡馆', 'password')).toBe(true);
  expect(setup.view().state).toMatchObject({ wifi: { state: 'online', name: '咖啡馆' }, link: 'asking' });
  // The server took the ticket.
  known.push({ id: 'device-2', name: '书房', display: display.id });
  display.state.link = 'linked';
  display.changed();
  await vi.waitFor(() => expect(setup.view().device).toEqual({ id: 'device-2', name: '书房' }));
  expect(setup.view().linking).toBeUndefined();
});

test('627.3 · 绑在别人账户上的圆屏先问再换', async () => {
  const display = fakeDisplay({ random, token });
  const { setup, connect } = home({ display });
  await connect();
  expect(setup.view().step).toBe('taken');
  expect(display.code).toBeUndefined();
  await setup.showCode();
  expect(setup.view().step).toBe('code');
  expect(display.code).toMatch(/^\d{6}$/);
});

test('627.2 · 圆屏不认这个账户了，就当新圆屏处理', async () => {
  const display = fakeDisplay({ random, token: 'a-newer-token-of-the-same-display-0000' });
  const { setup, connect } = home({ display, mine: true });
  await connect();
  expect(setup.view()).toMatchObject({ step: 'taken' });
  expect(setup.view().device).toBeUndefined();
});

// `refused`: it is linked to another account and stays there.
test.each(['code', 'refused'] as const)('627.5 · 票没有用上会说明，可以再试，圆屏说 %s', async said => {
  const display = fakeDisplay({ random });
  const { setup, connect } = home({ display });
  await connect();
  await setup.enter(display.code!);
  await setup.link('书房');
  display.state.link = said;
  display.changed();
  await vi.waitFor(() => expect(setup.view().linking).toBe('failed'));
  expect(await setup.link('书房')).toBe(true);
  expect(setup.view().linking).toBe('waiting');
});

test('627.5 · 圆屏说绑好了，列表里却没有它，就不当成绑到了我的账户', async () => {
  const display = fakeDisplay({ random });
  const { setup, connect, account, known } = home({ display });
  await connect();
  await setup.enter(display.code!);
  const said = (link: typeof display.state.link) => {
    display.state.link = link;
    display.changed();
  };
  await setup.link('书房');
  said('linked');
  await vi.waitFor(() => expect(setup.view().linking).toBe('failed'));
  // 晚一点在列表里看到它，就改过来。
  known.push({ id: 'device-2', name: '书房', display: display.id });
  said('linked');
  await vi.waitFor(() => expect(setup.view()).toMatchObject({ linking: undefined, device: { name: '书房' } }));
  // 票过期了，圆屏又没有网络。
  await setup.link('书房');
  said('off');
  await vi.waitFor(() => expect(setup.view().linking).toBe('failed'));
  // 列表读不到时，听圆屏的。
  await setup.link('书房');
  account.devices = () => Promise.reject(new Error('offline'));
  said('linked');
  await vi.waitFor(() => expect(setup.view().linking).toBeUndefined());
});

test('627.8 · 先前的错误不算断开的原因', async () => {
  const display = fakeDisplay({ random });
  const { setup, connect } = home({ display });
  await connect();
  await setup.enter(display.code === '000000' ? '000001' : '000000');
  expect(setup.view().problem).toBe('code');
  display.unplug();
  expect(setup.view()).toMatchObject({ step: 'failed', problem: 'closed' });
});

test('627.1 · 还在连接时就离开，连上以后不打招呼，马上断开', async () => {
  const display = fakeDisplay({ random });
  const { setup } = home({ display });
  const wire = display.connect();
  const write = vi.spyOn(wire, 'write');
  const close = vi.spyOn(wire, 'close');
  let arrive: (reached: typeof wire) => void;
  const connecting = setup.connect(() => new Promise(resolve => (arrive = resolve)));
  setup.close();
  arrive!(wire);
  await connecting;
  expect(write).not.toHaveBeenCalled();
  expect(close).toHaveBeenCalled();
});

test('627.8 · 断开、连不上和服务器出错都说明原因', async () => {
  const display = fakeDisplay({ random, token });
  const { setup, connect } = home({ display, mine: true });
  await connect();
  display.unplug();
  expect(setup.view()).toMatchObject({ step: 'failed', problem: 'closed' });
  await setup.connect(() => Promise.reject(new Error('no bluetooth')));
  expect(setup.view()).toMatchObject({ step: 'failed', problem: new Error('no bluetooth') });

  const offline = displaySetup(
    { ...home({ display }).account, devices: () => Promise.reject(new Error('offline')) },
    random
  );
  const wire = display.connect();
  const close = vi.spyOn(wire, 'close');
  await offline.connect(async () => wire);
  expect(offline.view()).toMatchObject({ step: 'failed', problem: new Error('offline') });
  await vi.waitFor(() => expect(close).toHaveBeenCalled());
});

const not = (code: string) => (code === '000000' ? '000001' : '000000');

test('627.3 · 错到第三次圆屏就收起数字，换数字、重新连接、换一个窗口都不多给机会；要等由圆屏说了算', async () => {
  const display = fakeDisplay({ random });
  const { setup, connect } = home({ display });
  await connect();
  await setup.enter(not(display.code!));
  await setup.showCode();
  await setup.enter(not(display.code!));
  expect(setup.view().problem).toBe('code');
  display.unplug();
  // Another window or phone knows nothing of the tries before, and does not claim to.
  const other = home({ display });
  await other.connect();
  await other.setup.enter(not(display.code!));
  expect(display.code).toBeUndefined();
  expect(other.setup.view()).toMatchObject({ step: 'code', problem: 'code' });
  await other.setup.enter('123456');
  expect(other.setup.view()).toMatchObject({ step: 'code', problem: 'blocked' });
  expect(other.setup.view().until).toBeUndefined();
  // The display hangs up at some point. That is not why it did not work.
  display.unplug();
  expect(other.setup.view()).toMatchObject({ step: 'failed', problem: 'blocked' });
  // Switched off and on again it has forgotten all of them. The first window believes what it says.
  Object.assign(display, { blocked: false, tried: 0 });
  await connect();
  await setup.enter(not(display.code!));
  expect(setup.view().problem).toBe('code');
  expect(setup.view().until).toBeGreaterThan(Date.now());
  await setup.enter(display.code!);
  expect(setup.view().step).toBe('ready');
});

test('627.3 · 同一组数字连错三次，马上说要等，不再倒数，也不怪距离太远', async () => {
  const display = fakeDisplay({ random });
  const { setup, connect } = home({ display });
  await connect();
  for (const problem of ['code', 'code', 'blocked']) {
    await setup.enter(not(display.code!));
    expect(setup.view()).toMatchObject({ step: 'code', problem });
  }
  expect([display.code, setup.view().until]).toEqual([undefined, undefined]);
  display.unplug();
  expect(setup.view()).toMatchObject({ step: 'failed', problem: 'blocked' });
});

test('627.3 · 圆屏收起了数字，就请它显示新的，不用重启', async () => {
  const display = fakeDisplay({ random });
  const { setup, connect } = home({ display });
  await connect();
  const shown = display.code!;
  display.code = undefined;
  await setup.enter(shown);
  expect(setup.view()).toMatchObject({ step: 'code', problem: 'expired' });
  expect(setup.view().until).toBeUndefined();
  await setup.showCode();
  expect(setup.view().until).toBeGreaterThan(Date.now());
  await setup.enter(display.code!);
  expect(setup.view().step).toBe('ready');
});

test('627.5 · 先绑定，断开后再连上配网，绑好了也认得是自己的', async () => {
  const display = fakeDisplay({ random });
  const { setup, connect, known } = home({ display });
  await connect();
  await setup.enter(display.code!);
  await setup.link('书房');
  setup.close();
  await connect();
  await setup.enter(display.code!);
  await setup.join('Home', 'password');
  expect(setup.view().linking).toBeUndefined();
  known.push({ id: 'device-2', name: '书房', display: display.id });
  display.state.link = 'linked';
  display.changed();
  await vi.waitFor(() => expect(setup.view().device?.name).toBe('书房'));
});

test('628.3 · 静音时看得出来，选哪一档都恢复，别的设置不影响', async () => {
  const display = fakeDisplay({ random, token });
  const { setup, connect } = home({ display, mine: true });
  await connect();
  const shown = () => shownSettings({ ...setup.view(), state: setup.view().state! });
  expect(shown().muted).toBe(false);
  display.state.settings.muted = 1;
  display.changed();
  await vi.waitFor(() => expect(shown().muted).toBe(true));
  await setup.change({ light: 40 });
  expect(shown()).toMatchObject({ light: 40, volume: 1, muted: true });
  const sent = setup.change({ volume: 1 });
  expect(shown().muted).toBe(false);
  await sent;
  expect(shown()).toMatchObject({ volume: 1, muted: false });
});

test('627.6 · 连着改的设置一个不丢，马上显示；接着做的事排在后面', async () => {
  const display = fakeDisplay({ random, token });
  const { setup, connect } = home({ display, mine: true });
  await connect();
  display.asked.length = 0;
  void setup.change({ light: 75 });
  void setup.change({ light: 85 });
  void setup.change({ volume: 3 });
  const last = setup.change({ light: 95 });
  expect(setup.view().chosen).toEqual({ light: 95, volume: 3 });
  const searched = setup.scan();
  expect(await last).toBe(true);
  expect(await searched).toBe(true);
  expect(setup.view().networks).toContain('Home');
  expect(display.state.settings).toMatchObject({ light: 95, volume: 3 });
  expect(setup.view().chosen).toBeUndefined();
  // The first one, then all the others in one.
  expect(display.asked).toEqual(['set', 'set', 'scan']);
  // Back to what the display has when it did not take it.
  display.unplug();
  expect(await setup.change({ light: 5 })).toBe(false);
  expect(setup.view().chosen).toBeUndefined();
});
