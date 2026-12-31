import { displayNotices, displayService, displayWrites, LinkError, type Wire } from '@meetmomo/momo-display';

// The Bluetooth of the browser, for the round display (MOMO-US-627). Chrome and Edge have it, Safari and Firefox do not.

// `blocked`: the browser could, but the computer has none, or Bluetooth is not allowed for this page. When it is only
// switched off, Chrome says `on` and its own list tells the person.
export type Bluetooth = 'none' | 'blocked' | 'on';
export async function bluetoothNow(): Promise<Bluetooth> {
  if (!navigator.bluetooth) return 'none';
  return (await navigator.bluetooth.getAvailability()) ? 'on' : 'blocked';
}

// Opens the browser's own list of what is nearby, which it only does for a click and before anything else is waited for.
// Nothing comes back when the person closed the list.
export async function chooseDisplay(): Promise<BluetoothDevice | undefined> {
  try {
    return await navigator.bluetooth.requestDevice({ filters: [{ services: [displayService] }] });
  } catch (error) {
    // The same kind of error also stands for a permission that was refused. Only the words tell them apart.
    if (error instanceof DOMException && error.name === 'NotFoundError' && /cancel/i.test(error.message)) return;
    throw error;
  }
}

// A browser may wait for a display that is gone without ever giving up.
const connectMs = 20_000;

// All connections of a page to one display are the same one. Only the last attempt may end it.
const latest = new WeakMap<BluetoothDevice, symbol>();

// Connects to a display that was chosen before. This needs no click, so it also works for connecting again.
export async function wireTo(device: BluetoothDevice): Promise<Wire> {
  const gatt = device.gatt!;
  const attempt = Symbol();
  latest.set(device, attempt);
  const hangUp = () => {
    if (latest.get(device) === attempt) gatt.disconnect();
  };
  let open = true;
  let on: Parameters<Wire['listen']>[0] | undefined;
  const ended = () => {
    open = false;
    on?.closed();
  };
  async function connect() {
    const service = await (await gatt.connect()).getPrimaryService(displayService);
    const writes = await service.getCharacteristic(displayWrites);
    const notices = await service.getCharacteristic(displayNotices);
    device.addEventListener('gattserverdisconnected', ended, { once: true });
    // The display answers through these, so they have to be on before it is asked anything.
    await notices.startNotifications();
    return { writes, notices };
  }
  let late: ReturnType<typeof setTimeout> | undefined;
  try {
    const { writes, notices } = await Promise.race([
      connect(),
      new Promise<never>((_, reject) => (late = setTimeout(() => reject(new LinkError('closed')), connectMs)))
    ]);
    return {
      write: (part, answered) => {
        const bytes = part as Uint8Array<ArrayBuffer>;
        return answered ? writes.writeValueWithResponse(bytes) : writes.writeValueWithoutResponse(bytes);
      },
      listen(listener) {
        on = listener;
        notices.addEventListener('characteristicvaluechanged', () => {
          const { buffer, byteOffset, byteLength } = notices.value!;
          listener.part(new Uint8Array(buffer, byteOffset, byteLength));
        });
        // It may have hung up while the account was still being asked.
        if (!open) listener.closed();
      },
      close: hangUp
    };
  } catch {
    hangUp();
    throw new LinkError('closed');
  } finally {
    clearTimeout(late);
  }
}
