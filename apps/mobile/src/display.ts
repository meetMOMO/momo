import { requireOptionalNativeModule } from 'expo';
import { getRandomBytes } from 'expo-crypto';
import type { Devices, DisplaySecret, DisplayTicketMade } from '@meetmomo/momo-contract';
import {
  displayNotices,
  displayService,
  displaySetup,
  displayWrites,
  LinkError,
  type Account,
  type SetupTask,
  type SetupView,
  type Wire
} from '@meetmomo/momo-display';
import { momoFace } from '@meetmomo/momo-display/face';
import { bluetooth, type State } from '../modules/bluetooth/index.ts';
import { client } from './app.ts';
import { Failure, told } from './client.ts';
import { devices, display as text, failed, language, own } from './text.ts';

// The round display over the Bluetooth of this phone (MOMO-US-627). What happens step by step is in packages/display,
// which the web page uses too. Nothing here starts by itself: a link from elsewhere can open the page as well.
const encode = (part: Uint8Array) => btoa(String.fromCharCode(...part));
const decode = (text: string) => Uint8Array.from(atob(text), letter => letter.charCodeAt(0));

// Ends the present connection, however far it has come.
let hangUp: (() => void) | undefined;
export async function wireTo(key: string): Promise<Wire> {
  let on: Parameters<Wire['listen']>[0] | undefined;
  let over = false;
  // Once it is over it must not touch the next connection, which may be to the same display.
  const end = (ask: boolean) => {
    if (over) return;
    over = true;
    for (const listener of listeners) listener.remove();
    if (ask) void bluetooth.disconnect(key).catch(() => {});
    on?.closed();
  };
  const listeners = [
    bluetooth.addListener('part', event => event.key === key && on?.part(decode(event.data))),
    bluetooth.addListener('closed', event => event.key === key && end(false))
  ];
  hangUp?.();
  hangUp = () => end(true);
  try {
    await bluetooth.connect(key, displayService, displayWrites, displayNotices);
  } catch {
    end(false);
  }
  // Also when the page was left meanwhile.
  if (over) throw new LinkError('closed');
  return {
    write: (part, answered) =>
      over ? Promise.reject(new LinkError('closed')) : bluetooth.write(key, encode(part), answered),
    listen(next) {
      on = next;
      // It may have ended while the server was still being asked.
      if (over) next.closed();
    },
    close: () => end(true)
  };
}

// Whom the recordings go to, as the page showed it when the user agreed. The server refuses if that has changed since.
let receiver: string | undefined;
const account: Account = {
  async devices() {
    const { address, devices: known } = await client.call<Devices>('GET', '/devices');
    return {
      open: !!address,
      known: known.map(({ id, name, display }) => ({ id, name: name ?? devices.clients.device, display }))
    };
  },
  secret: async (device, random) =>
    (await client.call<DisplaySecret>('POST', `/devices/${device}/secret`, random)).secret,
  ticket: async name =>
    (await client.call<DisplayTicketMade>('POST', '/devices/tickets', { name, receiver, understood: true })).ticket
};
export const setup = displaySetup(account, getRandomBytes);

export type Nearby = { key: string; rssi: number; id?: string | null };
export type Finding = {
  // `asking`: the system has the word, for the permission. `done`: the search is over.
  // `failed`: the system did not search.
  look: 'idle' | 'asking' | 'searching' | 'done' | 'denied' | 'failed' | Exclude<State, 'on'>;
  nearby: Nearby[];
};
// Why there was no search.
export const obstacles: Partial<Record<Finding['look'], string>> = {
  denied: text.denied,
  off: text.off,
  failed: own.display.failed,
  location: own.display.location,
  unsupported: own.display.unsupported
};
// Long enough for every display in the room. A search that never ends would empty the battery.
const searchMs = 15_000;
let finding: Finding = { look: 'idle', nearby: [] };
let round = 0;
let endSearch: (() => void) | undefined;
const watchers = new Set<() => void>();
const show = (change: Partial<Finding>) => {
  finding = { ...finding, ...change };
  for (const watcher of watchers) watcher();
};
function rest() {
  round++;
  endSearch?.();
  endSearch = undefined;
}
export const finder = {
  view: () => finding,
  subscribe(watcher: () => void) {
    watchers.add(watcher);
    return () => void watchers.delete(watcher);
  },
  // Only ever after a tap.
  async search() {
    rest();
    const mine = round;
    show({ look: 'asking', nearby: [] });
    try {
      let permission = await bluetooth.permission();
      if (permission !== 'granted') permission = await bluetooth.ask();
      const state = permission === 'denied' ? 'denied' : await bluetooth.state();
      if (mine !== round) return;
      if (state !== 'on') return show({ look: state });
      const heard = bluetooth.addListener('found', ({ key, rssi, id }) => {
        // The order stays as they were first heard, so that nothing moves away under a finger.
        const before = finding.nearby.find(other => other.key === key);
        const next = { key, rssi: before?.rssi ?? rssi, id: id ?? before?.id };
        show({ nearby: [...finding.nearby.filter(other => other.key !== key), next].sort((a, b) => b.rssi - a.rssi) });
      });
      const over = (look: Finding['look']) => {
        rest();
        show({ look });
      };
      const failed = bluetooth.addListener('failed', () => over('failed'));
      const timer = setTimeout(() => over('done'), searchMs);
      endSearch = () => {
        clearTimeout(timer);
        heard.remove();
        failed.remove();
        void bluetooth.stop().catch(() => {});
      };
      show({ look: 'searching' });
      await bluetooth.start(displayService);
    } catch {
      // Bluetooth went off in between.
      if (mine !== round) return;
      rest();
      show({ look: 'off' });
    }
  }
};
// Bluetooth that goes off ends the connection too. Moving closer would be the wrong advice then.
setup.subscribe(() => {
  const view = setup.view();
  if (view.step !== 'failed' || view.problem !== 'closed') return;
  void bluetooth.state().then(
    state => {
      if (state !== 'off' || setup.view() !== view) return;
      setup.close();
      show({ look: 'off', nearby: [] });
    },
    () => {}
  );
});
export async function connect(key: string) {
  rest();
  show({ look: 'done' });
  await setup.connect(() => wireTo(key));
  await greet();
}
export async function enter(digits: string) {
  if (await setup.enter(digits)) await greet();
}
// A display that nobody has set up yet shows both languages. It gets the one of this app.
async function greet() {
  const { step, state } = setup.view();
  if (step === 'ready' && state && !state.settings.language)
    await setup.change({ language: language === 'zh-CN' ? 'zh' : 'en' });
}
// The page is closed: no search and no connection stays.
export function leave() {
  rest();
  show({ look: 'idle', nearby: [] });
  setup.close();
  hangUp?.();
}
// The same when the app is no longer in front. Android counts its question for the permission as that.
export const away = () => void (finding.look !== 'asking' && leave());

// Displays of this account first, by their name.
export function named(nearby: Nearby[], known: Devices['devices'] = []) {
  const all = nearby.map(({ key, id }) => {
    const mine = id && known.find(({ display }) => display === id);
    return { key, mine: !!mine, label: mine ? text.mine(mine.name ?? devices.clients.device) : text.other };
  });
  return [...all.filter(({ mine }) => mine), ...all.filter(({ mine }) => !mine)];
}

export function link(name: string, agreed: string | undefined) {
  receiver = agreed;
  return setup.link(name);
}
// How it stands with the account. `handed`: a ticket was given to the display in this connection.
export function bond({ device, state, linking, open }: SetupView, handed: boolean) {
  if (device || (handed && !linking && state?.link === 'linked')) {
    if (state?.link === 'offline') return 'offline';
    return state?.wifi.state === 'online' ? 'linked' : 'resting';
  }
  if (linking === 'waiting') return state?.link === 'ticket' || state?.link === 'offline' ? state.link : 'linking';
  if (!open) return 'closed';
  if (linking === 'failed') return 'failed';
  // Not to this account, as far as it knows.
  return state?.link === 'linked' || state?.link === 'refused' ? 'taken' : 'unlinked';
}

// Part of Expo itself. A dark screen would put the app away and end the transfer.
const awake = requireOptionalNativeModule<{
  activate(tag: string): Promise<unknown>;
  deactivate(tag: string): Promise<unknown>;
}>('ExpoKeepAwake');
export async function giveFace() {
  await awake?.activate('display').catch(() => {});
  try {
    return await setup.face(async () => momoFace());
  } finally {
    void awake?.deactivate('display').catch(() => {});
  }
}

// What to say about anything that went wrong. `task`: what was being done.
export function sentence(problem: NonNullable<SetupView['problem']>, task?: SetupTask) {
  if (typeof problem === 'string')
    return task === 'join' && problem === 'rejected' ? text.wifi.rejected : text.problems[problem];
  // The user agreed to somebody else getting the recordings.
  if (problem instanceof Failure && problem.code === 'changed') return devices.errors.receiver;
  if (problem instanceof Failure && problem.code === 'offline') return text.problems.server;
  return failed(told(problem));
}
