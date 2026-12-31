import { randomBytes } from 'node:crypto';
import { expect, test, vi } from 'vitest';
import { displaySetup, type Account } from '../src/index.ts';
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
