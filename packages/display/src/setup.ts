import { LinkError, type LinkProblem } from './errors.js';
import {
  openLink,
  type About,
  type DisplayLink,
  type DisplaySettings,
  type DisplayState,
  type Random,
  type Wire
} from './link.js';

// What the phone app and the web page do with a round display, step by step (MOMO-US-627). They only draw it.

// What it needs from the account. Any error it throws ends up in `problem` as it is.
export interface Account {
  // `open`: the server takes new displays.
  devices(): Promise<{ open: boolean; known: { id: string; name: string; display: string | null }[] }>;
  // The secret for one connection to a display of this account.
  secret(device: string, random: { phone: string; display: string }): Promise<string>;
  ticket(name: string): Promise<string>;
}
export type SetupStep =
  | 'idle'
  | 'connecting'
  // Its digits are on the screen.
  | 'code'
  // Linked to somebody else. Whoever goes on takes it over.
  | 'taken'
  | 'ready'
  | 'failed';
export type SetupTask = 'code' | 'scan' | 'join' | 'leave' | 'set' | 'face' | 'link' | 'unlink';
export type SetupView = {
  step: SetupStep;
  about?: About;
  // The entry in the list of the account.
  device?: { id: string; name: string };
  // The server takes new displays.
  open?: boolean;
  // When the digits run out, in milliseconds of `now`. Missing: the display does not show any.
  until?: number;
  state?: DisplayState;
  // Settings that the user chose and the display does not have yet. A page shows them as if it had.
  chosen?: Partial<DisplaySettings>;
  networks?: string[];
  task?: SetupTask;
  progress?: number;
  problem?: LinkProblem | Error;
  // A ticket was handed over and nothing is known about it yet, or it did not work.
  linking?: 'waiting' | 'failed';
};

// The display hangs up after five minutes without a word.
const wordMs = 60_000;

// So many wrong tries, and it puts its digits away for a while.
const tries = 3;

// What was just chosen counts already, also while it is on its way.
export function shownSettings({ state, chosen }: { state: DisplayState; chosen?: Partial<DisplaySettings> }) {
  const { muted, ...settings } = state.settings;
  return { ...settings, ...chosen, muted: !!muted && chosen?.volume === undefined };
}

export function displaySetup(account: Account, random: Random, now = () => Date.now()) {
  let view: SetupView = { step: 'idle' };
  let link: DisplayLink | undefined;
  let round = 0;
  let word: ReturnType<typeof setInterval> | undefined;
  let sending: Promise<boolean> | undefined;
  // Wrong tries for the digits that the display shows now.
  let wrong = 0;
  const listeners = new Set<() => void>();
  const set = (change: Partial<SetupView>) => {
    view = { ...view, ...change };
    for (const listener of listeners) listener();
  };
  const problemOf = (error: unknown) =>
    error instanceof LinkError ? error.code : error instanceof Error ? error : new Error(String(error));

  function drop() {
    round++;
    clearInterval(word);
    const old = link;
    link = undefined;
    old?.close();
  }
  function heard(state: DisplayState) {
    const { linking, device, state: before } = view;
    // `refused`: it still belongs to another account, and the server did not take the ticket. `off`: the ticket ran out.
    const failed = linking === 'waiting' && ['off', 'code', 'closed', 'refused'].includes(state.link);
    set({ state, ...(failed ? { linking: 'failed' as const } : {}) });
    // Also one that got its ticket in an earlier connection.
    if (state.link === 'linked' && (linking || (!device && before?.link !== 'linked'))) void recognise();
  }
  // It says that it is linked, but not to whom. The list of this account knows.
  async function recognise() {
    const mine = round;
    try {
      const { known } = await account.devices();
      const device = known.find(({ display }) => display === view.about?.id);
      if (mine !== round) return;
      if (device) set({ device: { id: device.id, name: device.name }, linking: undefined });
      else if (view.linking) set({ linking: 'failed' });
    } catch {
      // Then its word has to do. Its name comes with the next connection.
      if (mine === round) set({ linking: undefined });
    }
  }
  async function ready(mine: number) {
    const state = await link!.request<DisplayState>('state');
    if (mine !== round) return;
    link!.onState(heard);
    clearInterval(word);
    word = setInterval(() => void link?.request<DisplayState>('state').then(heard, () => {}), wordMs);
    set({ step: 'ready', state, until: undefined, problem: undefined, task: undefined });
    // It was linked while its digits were typed.
    if (state.link === 'linked' && !view.device && !view.about?.linked) void recognise();
  }
  // Does one thing at a time. What goes wrong is shown and changes nothing else.
  async function task(name: SetupTask, work: (link: DisplayLink) => Promise<void>) {
    const mine = round;
    // Settings take no time, so everything else waits for them.
    if (name !== 'set') while (sending) await sending;
    if (!link || mine !== round || view.task) return false;
    set({ task: name, problem: undefined });
    try {
      await work(link);
      return mine === round;
    } catch (error) {
      if (mine === round) set({ problem: problemOf(error) });
      return false;
    } finally {
      if (mine === round) set({ task: undefined, progress: undefined });
    }
  }
  // One after the other. What is chosen while some are on their way goes right after them.
  async function send() {
    const mine = round;
    let sent = true;
    while (sent && mine === round && view.chosen) {
      const now = Object.entries(view.chosen) as [keyof DisplaySettings, unknown][];
      sent = await task('set', async opened => {
        const { settings } = await opened.request<{ settings: DisplaySettings }>('set', Object.fromEntries(now));
        const left = Object.entries(view.chosen ?? {}).filter(
          entry => !now.some(([name, value]) => name === entry[0] && value === entry[1])
        );
        set({ state: { ...view.state!, settings }, chosen: left.length ? Object.fromEntries(left) : undefined });
      });
    }
    if (mine === round) set({ chosen: undefined });
    return sent;
  }
  // The display counts wrong tries over connections and windows, and after the last one that it allows it hides the digits
  // without a word. Only three for the same digits are certain from here. Otherwise it says so to the next try.
  const hidden = (mine: number) => (error: unknown) => {
    if (mine !== round || !(error instanceof LinkError)) throw error;
    const problem = error.code === 'code' && ++wrong === tries ? 'blocked' : error.code;
    if (problem === 'expired' || problem === 'blocked') set({ until: undefined });
    throw new LinkError(problem);
  };
  async function askCode() {
    const seconds = await link!.showCode().catch(hidden(round));
    wrong = 0;
    set({ step: 'code', until: now() + seconds * 1000 });
  }

  return {
    view: () => view,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    // `wire` comes from the Bluetooth of the phone or the browser.
    async connect(wire: () => Promise<Wire>) {
      drop();
      const mine = round;
      view = { step: 'connecting' };
      set({});
      try {
        const [made, { open, known }] = await together(wire(), account.devices());
        // Left in the meantime. The display takes only one greeting for each connection, so there must be none.
        if (mine !== round) return void Promise.resolve(made.close()).catch(() => {});
        const opened = await openLink(made, random);
        if (mine !== round) return opened.close();
        link = opened;
        const { about } = opened;
        const device = known.find(({ display }) => display === about.id);
        set({ about, open });
        opened.onEnd(() => {
          if (mine !== round) return;
          clearInterval(word);
          link = undefined;
          // What went wrong before is not why it hung up. Only after too many wrong digits it is.
          const problem = view.problem === 'blocked' ? 'blocked' : 'closed';
          set({ step: 'failed', task: undefined, progress: undefined, chosen: undefined, problem });
        });
        if (device) {
          const secret = await account.secret(device.id, opened.random);
          const known = await opened.prove(secret).then(
            () => true,
            // It has forgotten this account, or was never told. Then it is like any other display.
            error => {
              if (error instanceof LinkError && error.code === 'code') return false;
              throw error;
            }
          );
          if (mine !== round) return;
          if (known) {
            set({ device: { id: device.id, name: device.name } });
            return await ready(mine);
          }
        }
        if (about.linked) return set({ step: 'taken' });
        await askCode();
      } catch (error) {
        if (mine !== round) return;
        const problem = problemOf(error);
        drop();
        set({ step: 'failed', problem });
      }
    },
    // Shows digits, for the first time after `taken` or again when they ran out.
    showCode: () => task('code', askCode),
    enter: (digits: string) =>
      task('code', async opened => {
        const mine = round;
        await opened.enterCode(digits).catch(hidden(mine));
        await ready(mine);
      }),
    link: (name: string) =>
      task('link', async opened => {
        await opened.request('link', { ticket: await account.ticket(name) });
        set({ linking: 'waiting' });
      }),
    unlink: () =>
      task('unlink', async opened => {
        await opened.request('unlink');
        set({ device: undefined, linking: undefined });
      }),
    scan: () =>
      task('scan', async opened => {
        const { networks } = await opened.request<{ networks: string[] }>('scan');
        set({ networks });
      }),
    join: (name: string, secret: string) =>
      task('join', async opened => {
        await opened.request('join', { name, secret });
        heard(await opened.request<DisplayState>('state'));
      }),
    leave: () =>
      task('leave', async opened => {
        await opened.request('leave');
        heard(await opened.request<DisplayState>('state'));
      }),
    async change(settings: Partial<DisplaySettings>) {
      if (view.step !== 'ready') return false;
      set({ chosen: { ...view.chosen, ...settings } });
      return (sending ??= send().finally(() => (sending = undefined)));
    },
    face: (pack: () => Promise<Uint8Array>) =>
      task('face', async opened => {
        set({ progress: 0 });
        await opened.face(await pack(), progress => set({ progress }));
        heard(await opened.request<DisplayState>('state'));
      }),
    close() {
      drop();
      view = { step: 'idle' };
      set({});
    }
  };
}
export type DisplaySetup = ReturnType<typeof displaySetup>;

// Both at once. When the account does not answer, the connection must not stay open.
async function together<T>(wire: Promise<Wire>, other: Promise<T>): Promise<[Wire, T]> {
  try {
    return await Promise.all([wire, other]);
  } catch (error) {
    void wire.then(made => made.close()).catch(() => {});
    throw error;
  }
}
