import { randomBytes } from 'node:crypto';
import { displaySetup, openLink } from '@meetmomo/momo-display';
import { sessionSecret } from '@meetmomo/momo-display/keys';
import { fakeDisplay } from '@meetmomo/momo-display/testing';
import { afterEach, expect, test, vi } from 'vitest';
import { fakeBluetooth } from '../browser/fixtures/fake-bluetooth.ts';
import { bluetoothNow, chooseDisplay, wireTo } from '../src/display-bluetooth.ts';

// MOMO-US-627, the Bluetooth of the browser. The display behind it speaks the real protocol.
const random = (count: number) => new Uint8Array(randomBytes(count));
const token = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0In0.c2lnbmF0dXJl';
const service = 'd9034700-6c8c-498d-9e22-091ca74f1460';

function nearby(options: Partial<Parameters<typeof fakeDisplay>[0]> = {}) {
  const display = fakeDisplay({ random, token, ...options });
  const bluetooth = fakeBluetooth(display);
  vi.stubGlobal('navigator', { bluetooth });
  return { display, bluetooth };
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test('627.1 · 分得清没有蓝牙、不让用和能用', async () => {
  vi.stubGlobal('navigator', {});
  expect(await bluetoothNow()).toBe('none');
  const { bluetooth } = nearby();
  expect(await bluetoothNow()).toBe('on');
  bluetooth.available = false;
  expect(await bluetoothNow()).toBe('blocked');
});

test('627.1 · 点击后马上打开浏览器的列表，只列圆屏；关掉列表不算出错', async () => {
  const { bluetooth } = nearby();
  const chosen = chooseDisplay();
  // Before anything is waited for, or the browser no longer counts the click.
  expect(bluetooth.calls).toEqual([`choose {"filters":[{"services":["${service}"]}]}`]);
  expect(await chosen).toBe(bluetooth.device);
  bluetooth.choice = 'nothing';
  expect(await chooseDisplay()).toBeUndefined();
  bluetooth.choice = 'refused';
  await expect(chooseDisplay()).rejects.toThrow('disabled Web Bluetooth');
  bluetooth.choice = 'forbidden';
  await expect(chooseDisplay()).rejects.toThrow('Not allowed');
});

test('627.4 · 先打开通知再写；要回执和不要回执的写法分开；关闭会断开', async () => {
  const { display, bluetooth } = nearby();
  const link = await openLink(await wireTo(bluetooth.device), random);
  expect(bluetooth.calls.slice(0, 3)).toEqual(['connect', 'listen', 'write']);
  await link.prove(sessionSecret(token, display.id, link.random.phone, link.random.display));
  expect(await link.request('state')).toMatchObject({ link: 'linked' });
  expect(bluetooth.calls).not.toContain('write without response');
  await link.face((await import('@meetmomo/momo-display/face')).momoFace());
  expect(display.face?.length).toBeGreaterThan(1000);
  expect(bluetooth.calls).toContain('write without response');
  link.close();
  expect(bluetooth.calls.at(-1)).toBe('disconnected');
});

test('627.8 · 圆屏断开会通知，再连一次不用重新选', async () => {
  const { display, bluetooth } = nearby();
  const ended = vi.fn();
  const link = await openLink(await wireTo(bluetooth.device), random);
  link.onEnd(ended);
  display.unplug();
  expect(ended).toHaveBeenCalledOnce();
  await expect(link.request('state')).rejects.toMatchObject({ code: 'closed' });
  const again = await openLink(await wireTo(bluetooth.device), random);
  expect(again.about.id).toBe(display.id);
  // The end of the first connection is not the end of the second.
  expect(ended).toHaveBeenCalledOnce();
  expect(again.open).toBe(true);
});

test('627.8 · 还没开始说话就断开，也会通知', async () => {
  const { display, bluetooth } = nearby();
  const wire = await wireTo(bluetooth.device);
  display.unplug();
  await expect(openLink(wire, random)).rejects.toMatchObject({ code: 'closed' });
});

test('627.8 · 连不上按断开处理，不说成服务器的错；一直没有回应会放弃', async () => {
  const { bluetooth } = nearby();
  bluetooth.reachable = false;
  const setup = displaySetup(
    { devices: async () => ({ open: true, known: [] }), secret: async () => '', ticket: async () => '' },
    random
  );
  await setup.connect(() => wireTo(bluetooth.device));
  expect(setup.view()).toMatchObject({ step: 'failed', problem: 'closed' });

  vi.useFakeTimers();
  const connect = vi.spyOn(bluetooth.device.gatt!, 'connect').mockReturnValue(new Promise(() => {}));
  const late = expect(wireTo(bluetooth.device)).rejects.toMatchObject({ code: 'closed' });
  await vi.advanceTimersByTimeAsync(20_000);
  await late;
  expect(connect).toHaveBeenCalledOnce();
});

test('627.8 · 连到一半离开再重连，先前那次晚到也不会断开新的连接', async () => {
  const { bluetooth } = nearby({ token: undefined });
  const gatt = bluetooth.device.gatt!;
  const connect = gatt.connect.bind(gatt);
  let arrive = () => {};
  vi.spyOn(gatt, 'connect').mockImplementationOnce(
    () => new Promise(resolve => (arrive = () => void connect().then(resolve)))
  );
  const setup = displaySetup(
    { devices: async () => ({ open: true, known: [] }), secret: async () => '', ticket: async () => '' },
    random
  );
  const first = setup.connect(() => wireTo(bluetooth.device));
  setup.close();
  await setup.connect(() => wireTo(bluetooth.device));
  expect(setup.view().step).toBe('code');
  arrive();
  await first;
  expect(setup.view().step).toBe('code');
  expect(bluetooth.calls).not.toContain('disconnected');
  setup.close();
  expect(bluetooth.calls.at(-1)).toBe('disconnected');
});
