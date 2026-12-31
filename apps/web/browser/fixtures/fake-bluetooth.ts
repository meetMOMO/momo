import { displayNotices, displayService, displayWrites } from '@meetmomo/momo-display';
import type { FakeDisplay } from '@meetmomo/momo-display/testing';

// For a test that loads this file into the page, which is where both of them have to be.
export { fakeDisplay } from '@meetmomo/momo-display/testing';

// What navigator.bluetooth looks like with one round display nearby (MOMO-US-627). `display` speaks the real protocol.
// It keeps to the rules of the browser that matter here: one step after the other, and nothing after the connection ended.
export function fakeBluetooth(display: Pick<FakeDisplay, 'connect'>) {
  const bluetooth = {
    available: true,
    // What the person does with the browser's list of devices.
    choice: 'display' as 'display' | 'nothing' | 'forbidden' | 'refused',
    // Out of reach: the browser does not get through to it.
    reachable: true,
    // Milliseconds for every part, to see what the page shows meanwhile.
    delay: 0,
    // Every call, in order.
    calls: [] as string[],
    device: undefined as unknown as BluetoothDevice,
    getAvailability: async () => bluetooth.available,
    async requestDevice(options: RequestDeviceOptions) {
      bluetooth.calls.push(`choose ${JSON.stringify(options)}`);
      if (bluetooth.choice === 'nothing')
        throw new DOMException('User cancelled the requestDevice() chooser.', 'NotFoundError');
      if (bluetooth.choice === 'refused')
        throw new DOMException('User or their enterprise policy has disabled Web Bluetooth.', 'NotFoundError');
      if (bluetooth.choice === 'forbidden') throw new DOMException('Not allowed.', 'SecurityError');
      return bluetooth.device;
    }
  };
  let wire: ReturnType<FakeDisplay['connect']> | undefined;
  const device = new EventTarget();
  const notices = Object.assign(new EventTarget(), {
    value: undefined as DataView | undefined,
    async startNotifications() {
      bluetooth.calls.push('listen');
      wire!.listen({
        part(part) {
          // Somewhere inside a larger buffer, as a browser may do it.
          const buffer = new Uint8Array(part.length + 3);
          buffer.set(part, 3);
          notices.value = new DataView(buffer.buffer, 3);
          notices.dispatchEvent(new Event('characteristicvaluechanged'));
        },
        closed
      });
    }
  });
  function closed() {
    if (!wire) return;
    wire = undefined;
    bluetooth.calls.push('disconnected');
    device.dispatchEvent(new Event('gattserverdisconnected'));
  }
  async function write(part: Uint8Array, answered: boolean) {
    if (!wire) throw new DOMException('GATT Server is disconnected.', 'NetworkError');
    bluetooth.calls.push(answered ? 'write' : 'write without response');
    if (bluetooth.delay) await new Promise(resolve => setTimeout(resolve, bluetooth.delay));
    await wire?.write(part.slice(), answered);
  }
  const writes = {
    writeValueWithResponse: (part: Uint8Array) => write(part, true),
    writeValueWithoutResponse: (part: Uint8Array) => write(part, false)
  };
  const service = {
    async getCharacteristic(uuid: string) {
      if (uuid === displayWrites) return writes;
      if (uuid === displayNotices) return notices;
      throw new DOMException('No such characteristic.', 'NotFoundError');
    }
  };
  const gatt = {
    async connect() {
      bluetooth.calls.push('connect');
      if (!bluetooth.reachable) throw new DOMException('Connection failed.', 'NetworkError');
      // A page has one connection to a device, however often it asks for it.
      wire ??= display.connect();
      return gatt;
    },
    async getPrimaryService(uuid: string) {
      if (uuid !== displayService) throw new DOMException('No such service.', 'NotFoundError');
      return service;
    },
    disconnect() {
      const old = wire;
      closed();
      void old?.close();
    }
  };
  bluetooth.device = Object.assign(device, { id: 'nearby', name: 'MOMO146', gatt }) as unknown as BluetoothDevice;
  return bluetooth;
}
export type FakeBluetooth = ReturnType<typeof fakeBluetooth>;
