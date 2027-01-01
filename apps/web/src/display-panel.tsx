import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { Devices, DisplaySecret, DisplayTicket, DisplayTicketMade } from '@meetmomo/momo-contract';
import {
  displaySetup,
  shownSettings,
  type Account,
  type DisplaySettings,
  type DisplaySetup,
  type DisplayState,
  type SetupTask,
  type SetupView
} from '@meetmomo/momo-display';
import { displayCopy } from '@meetmomo/momo-wording';
import { api, RequestError } from './chat-api';
import { DeviceConsent } from './device-consent';
import { devicesCopy } from './devices-copy';
import { bluetoothNow, chooseDisplay, wireTo, type Bluetooth } from './display-bluetooth';
import { Modal, useAsk } from './overlays';
import type { UiLanguage } from './i18n';

type Copy = (typeof displayCopy)[UiLanguage];
type Ready = SetupView & { state: DisplayState };

const random = (count: number) => crypto.getRandomValues(new Uint8Array(count));
// Whoever listens or uses the keyboard goes on where the page does. Only called when the element appears.
const takeFocus = (element: HTMLElement | null) => element?.focus();

// Sets up a round display over Bluetooth (MOMO-US-627). What happens when is up to @meetmomo/momo-display, which the
// phone app uses as well. This only draws it. Closing the window ends the connection.
export function DisplayPanel({
  devices,
  language,
  expire,
  reload,
  close
}: {
  devices: Devices;
  language: UiLanguage;
  expire: () => void;
  // Reads the devices again, for this window and the list behind it.
  reload: () => Promise<void>;
  close: () => void;
}) {
  const text = displayCopy[language];
  const page = useRef({ devices, expire, reload });
  page.current = { devices, expire, reload };
  const [setup] = useState(() => displaySetup(accountOf(page), random));
  const view = useSyncExternalStore(setup.subscribe, setup.view);
  useEffect(() => setup.close, [setup]);

  const [bluetooth, setBluetooth] = useState<Bluetooth>(navigator.bluetooth ? 'on' : 'none');
  const check = () => bluetoothNow().then(setBluetooth, () => {});
  useEffect(() => void check(), []);
  const found = useRef<BluetoothDevice>(undefined);
  const choosing = useRef(false);
  const connect = () => {
    setBluetooth('on');
    void setup.connect(() => wireTo(found.current!));
  };
  async function search() {
    if (choosing.current) return;
    choosing.current = true;
    try {
      const device = await chooseDisplay();
      if (!device) return void check();
      found.current = device;
      connect();
    } catch {
      setBluetooth('blocked');
    } finally {
      choosing.current = false;
    }
  }
  const searchButton = (kind: 'primary' | 'secondary') => (
    <button type="button" className={`btn ${kind}`} onClick={() => void search()}>
      {text.search}
    </button>
  );
  const problem = problemText(text, language, view.problem);
  return (
    <Modal className="agent-panel devices-panel display-panel" aria-labelledby="display-title" close={close}>
      <div className="agent-heading">
        <img src="/momo.svg" alt="" width="26" />
        <h2 id="display-title">{text.title}</h2>
        <button type="button" aria-label={text.close} onClick={close}>
          <X size={19} />
        </button>
      </div>
      <div className="agent-body">
        {bluetooth === 'none' ? (
          <p>{text.unsupported}</p>
        ) : view.step === 'idle' ? (
          <>
            <p>{text.intro}</p>
            {bluetooth === 'blocked' && (
              <p className="agent-alert" role="alert">
                {text.blocked}
              </p>
            )}
            <div className="login-actions">{searchButton('primary')}</div>
          </>
        ) : view.step === 'connecting' ? (
          <p role="status" tabIndex={-1} ref={takeFocus}>
            {text.connecting}
          </p>
        ) : view.step === 'code' ? (
          <Digits key={view.until} text={text} language={language} setup={setup} view={view} problem={problem} />
        ) : view.step === 'taken' ? (
          <section className="display-part">
            <h3 tabIndex={-1} ref={takeFocus}>
              {text.taken.title}
            </h3>
            <p>{text.taken.text}</p>
            <Problem>{problem}</Problem>
            <div className="login-actions">
              <button
                type="button"
                className="btn primary"
                disabled={!!view.task}
                onClick={() => void setup.showCode()}
              >
                {text.taken.go}
              </button>
              <button type="button" className="btn secondary" onClick={setup.close}>
                {text.disconnect}
              </button>
            </div>
          </section>
        ) : view.step === 'failed' ? (
          <section className="display-part">
            <Problem>{bluetooth === 'blocked' ? text.blocked : problem}</Problem>
            <div className="login-actions">
              <button type="button" className="btn primary" ref={takeFocus} onClick={connect}>
                {text.again}
              </button>
              {searchButton('secondary')}
            </div>
          </section>
        ) : (
          view.state && (
            <Controls
              text={text}
              language={language}
              setup={setup}
              view={view as Ready}
              devices={devices}
              reload={reload}
            />
          )
        )}
      </div>
    </Modal>
  );
}

// What the connection needs from the server. `page` is read when it is used, because the consent may change meanwhile.
function accountOf(page: { current: { devices: Devices; expire: () => void; reload: () => Promise<void> } }): Account {
  async function ask<T>(...request: Parameters<typeof api>) {
    try {
      return await api<T>(...request);
    } catch (error) {
      if (error instanceof RequestError && error.status === 401) page.current.expire();
      throw error;
    }
  }
  return {
    async devices() {
      const { address, devices } = await ask<Devices>('/devices');
      return { open: !!address, known: devices.map(({ id, name, display }) => ({ id, name: name ?? '', display })) };
    },
    secret: async (device, random) => (await ask<DisplaySecret>(`/devices/${device}/secret`, 'POST', random)).secret,
    async ticket(name) {
      const body = { name, receiver: page.current.devices.receiver!, understood: true } satisfies DisplayTicket;
      try {
        return (await ask<DisplayTicketMade>('/devices/tickets', 'POST', body)).ticket;
      } catch (error) {
        // Somebody else would hear it now. The form shows who, and asks again.
        if (error instanceof RequestError && error.status === 409) await page.current.reload();
        throw error;
      }
    }
  };
}

function problemText(text: Copy, language: UiLanguage, problem: SetupView['problem'], task?: SetupTask) {
  if (!problem) return;
  if (problem instanceof RequestError && problem.status === 409) return devicesCopy[language].errors.receiver;
  if (problem instanceof RequestError && problem.status === 429) return devicesCopy[language].errors.limited;
  if (problem instanceof Error) return text.problems.server;
  return task === 'join' && problem === 'rejected' ? text.wifi.rejected : text.problems[problem];
}
const Problem = ({ children }: { children?: string }) =>
  children && (
    <p className="agent-alert" role="alert">
      {children}
    </p>
  );

// The six digits on the screen of the display. Mounted again for new ones, and when it shows none any more.
function Digits({
  text,
  language,
  setup,
  view,
  problem
}: {
  text: Copy;
  language: UiLanguage;
  setup: DisplaySetup;
  view: SetupView;
  problem?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const again = useRef<HTMLButtonElement>(null);
  const seconds = () => Math.max(0, Math.ceil(((view.until ?? 0) - Date.now()) / 1000));
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    const clock = setInterval(() => setLeft(seconds()), 1000);
    return () => clearInterval(clock);
  }, []);
  const checking = view.task === 'code';
  // Nobody can look at the display and try again once the time is over.
  const late = !left && view.problem === 'code';
  useEffect(() => {
    if (!checking) (left ? input : again).current?.focus();
  }, [checking]);
  async function enter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!(await setup.enter(input.current!.value))) return input.current?.select();
    // A display that was never set up shows two languages until somebody chose one.
    if (!setup.view().state?.settings.language) await setup.change({ language: language === 'en' ? 'en' : 'zh' });
  }
  return (
    <form className="display-part" onSubmit={enter}>
      <h3>{text.code.title}</h3>
      <p id="display-digits">{text.code.text}</p>
      <label className="agent-field">
        {text.code.field}
        <input
          ref={input}
          className="display-digits"
          required
          inputMode="numeric"
          autoComplete="off"
          pattern="\d{6}"
          maxLength={6}
          aria-describedby="display-digits"
          readOnly={checking}
        />
      </label>
      <div>
        {left > 0 && <small role="timer">{text.code.left(left)}</small>}
        <p role="status">{checking ? text.code.checking : left || (problem && !late) ? '' : text.code.expired}</p>
      </div>
      <Problem>{late ? undefined : problem}</Problem>
      <div className="login-actions">
        <button className="btn primary" disabled={checking || !left}>
          {text.code.submit}
        </button>
        <button
          ref={again}
          type="button"
          className={`btn ${left ? 'secondary' : 'primary'}`}
          disabled={checking}
          onClick={() => void setup.showCode()}
        >
          {text.code.again}
        </button>
      </div>
    </form>
  );
}

type Part = {
  text: Copy;
  language: UiLanguage;
  setup: DisplaySetup;
  view: Ready;
  // Something else is going on, and the display does one thing at a time.
  busy: boolean;
  // What went wrong with one of these.
  problem: (...tasks: SetupTask[]) => string | undefined;
};

function Controls({
  devices,
  reload,
  ...given
}: Omit<Part, 'busy' | 'problem'> & { devices: Devices; reload: () => Promise<void> }) {
  const { text, language, setup, view } = given;
  // Each part of the page says for itself what went wrong with it, so the last thing that was tried is remembered.
  const [last, setLast] = useState(view.task);
  if (view.task && view.task !== last) setLast(view.task);
  // Without Wi-Fi nothing else is of use. The order stays while the page is open.
  const [wifiFirst] = useState(view.state.wifi.state !== 'online');
  const part: Part = {
    ...given,
    // Settings take no time, and a slider that is switched off for a moment loses the keyboard.
    busy: !!view.task && view.task !== 'set',
    problem: (...tasks) => (last && tasks.includes(last) ? problemText(text, language, view.problem, last) : undefined)
  };
  const wifi = <Wifi {...part} />;
  return (
    <>
      <h3 tabIndex={-1} ref={takeFocus}>
        {view.device?.name || text.other}
      </h3>
      {wifiFirst && wifi}
      <Linking {...part} devices={devices} reload={reload} />
      <Screen {...part} />
      <Face {...part} />
      {!wifiFirst && wifi}
      <div className="display-part">
        <div className="login-actions">
          <button type="button" className="btn secondary" onClick={setup.close}>
            {text.disconnect}
          </button>
        </div>
      </div>
    </>
  );
}

function Wifi({ text, language, setup, view, busy, problem }: Part) {
  const { wifi } = view.state;
  const ask = useAsk();
  const heading = useRef<HTMLHeadingElement>(null);
  const secret = useRef<HTMLInputElement>(null);
  const [choosing, setChoosing] = useState(false);
  // The place in the list, or `other` for a name that is typed.
  const [chosen, setChosen] = useState('');
  const networks = view.networks ?? [];
  const typed = !networks.length || chosen === 'other';
  async function scan() {
    setChoosing(false);
    setChosen('');
    await setup.scan();
    // Also when it could not search now: the name can be typed.
    setChoosing(true);
  }
  async function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = typed ? String(data.get('name')) : networks[Number(chosen)]!;
    if (!(await setup.join(name, String(data.get('secret'))))) return secret.current?.focus();
    setChoosing(false);
    heading.current?.focus();
  }
  async function leave() {
    const sure = await ask({
      title: text.wifi.leaveTitle,
      text: text.wifi.leaveText,
      confirm: text.wifi.leave,
      cancel: devicesCopy[language].cancel,
      danger: true
    });
    if (sure) await setup.leave();
  }
  return (
    <section className="display-part" aria-labelledby="display-wifi">
      <h4 id="display-wifi" tabIndex={-1} ref={heading}>
        {text.wifi.title}
      </h4>
      <p role="status">
        {view.task === 'scan'
          ? text.wifi.scanning
          : view.task === 'join'
            ? text.wifi.trying
            : wifi.state === 'online'
              ? text.wifi.online(wifi.name ?? '')
              : text.wifi[wifi.state]}
      </p>
      {choosing && (
        <form onSubmit={join}>
          <fieldset disabled={busy}>
            {networks.length ? (
              <label className="agent-field">
                {text.wifi.choose}
                <select
                  ref={takeFocus}
                  className="ui-select"
                  required
                  value={chosen}
                  onChange={event => setChosen(event.target.value)}
                >
                  <option value="" disabled hidden />
                  {networks.map((name, index) => (
                    <option key={name} value={index}>
                      {name}
                    </option>
                  ))}
                  <option value="other">{text.wifi.other}</option>
                </select>
              </label>
            ) : (
              <p>{text.wifi.empty}</p>
            )}
            {typed && (
              <label className="agent-field">
                {text.wifi.name}
                <input
                  ref={networks.length ? undefined : takeFocus}
                  name="name"
                  required
                  maxLength={32}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                />
              </label>
            )}
            <label className="agent-field">
              {text.wifi.secret}
              <input
                ref={secret}
                name="secret"
                type="password"
                required
                minLength={8}
                maxLength={63}
                autoComplete="off"
              />
            </label>
            <button className="btn primary">{text.wifi.join}</button>
          </fieldset>
        </form>
      )}
      <Problem>{problem('scan', 'join', 'leave')}</Problem>
      <div className="login-actions">
        <button
          type="button"
          className={`btn ${choosing || wifi.state === 'online' ? 'secondary' : 'primary'}`}
          disabled={busy}
          onClick={() => void scan()}
        >
          {text.wifi.scan}
        </button>
        {wifi.state !== 'off' && (
          <button type="button" className="btn secondary" disabled={busy} onClick={() => void leave()}>
            {text.wifi.leave}
          </button>
        )}
      </div>
      <small>{text.wifi.hint}</small>
    </section>
  );
}

function Linking({
  text,
  language,
  setup,
  view,
  busy,
  problem,
  devices,
  reload
}: Part & { devices: Devices; reload: () => Promise<void> }) {
  const heading = useRef<HTMLHeadingElement>(null);
  // It took a ticket of this account, so being linked means being linked to this one, even before the list has it.
  const [ticket, setTicket] = useState(false);
  const { link, wifi } = view.state;
  const waiting = view.linking === 'waiting';
  const ours = !!view.device || (ticket && view.linking !== 'failed');
  const linked = ours && !waiting && link === 'linked';
  const listed = devices.devices.some(({ display }) => display === view.about?.id);
  useEffect(() => {
    if (linked && !listed) void reload();
  }, [linked, view.device?.id]);

  const closed = !view.open || link === 'closed';
  // One of this account may only be waiting for its network or the server. It has to be linked again when it says so.
  const lost = link === 'off' || link === 'code' || link === 'refused';
  const form = !closed && !waiting && (!ours || lost);
  const status = linked
    ? wifi.state === 'online'
      ? text.account.linked
      : text.account.resting
    : closed
      ? text.account.closed
      : link === 'offline'
        ? text.account.offline
        : link === 'ticket'
          ? text.account.ticket
          : waiting || (ours && link === 'asking')
            ? text.account.linking
            : // Linked, but not to this account as far as it knows.
              link === 'linked' || link === 'refused'
              ? text.taken.title
              : text.account.unlinked;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!(await setup.link(String(new FormData(event.currentTarget).get('name'))))) return;
    setTicket(true);
    heading.current?.focus();
  }
  return (
    <section className="display-part" aria-labelledby="display-account">
      <h4 id="display-account" tabIndex={-1} ref={heading}>
        {text.account.title}
      </h4>
      <p role="status">{status}</p>
      {view.linking === 'failed' && <Problem>{text.account.failed}</Problem>}
      {form && (
        <form onSubmit={submit}>
          <DeviceConsent
            devices={devices}
            language={language}
            busy={busy}
            linking={view.task === 'link'}
            error={problem('link')}
            submit={text.account.link}
          />
        </form>
      )}
    </section>
  );
}

function Screen({ text, setup, view, busy, problem }: Part) {
  const copy = text.screen;
  const settings = shownSettings(view);
  const send = (change: Partial<DisplaySettings>) => void setup.change(change);
  // While the slider is held. The display gets it once it was let go.
  const [held, hold] = useState<number>();
  const brightness = held ?? settings.light;
  const light = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // React calls "input" a change. The browser's own "change" comes once the slider was let go.
    const slider = light.current!;
    const done = () => {
      send({ light: slider.valueAsNumber });
      hold(undefined);
    };
    slider.addEventListener('change', done);
    return () => slider.removeEventListener('change', done);
  });
  // `now`: what it is instead of any of them. Nobody can choose that here.
  const choice = (
    label: string,
    value: number,
    options: string[],
    pick: (value: 0 | 1 | 2 | 3) => void,
    now?: string
  ) => (
    <label className="agent-preference">
      {label}
      <select
        className="ui-select"
        value={now ? '' : value}
        onChange={event => pick(Number(event.target.value) as 0 | 1 | 2 | 3)}
      >
        {now && (
          <option value="" disabled>
            {now}
          </option>
        )}
        {options.map((option, index) => (
          <option key={option} value={index}>
            {option}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <section className="display-part" aria-labelledby="display-screen">
      <h4 id="display-screen">{copy.title}</h4>
      <fieldset disabled={busy}>
        <label className="display-light">
          <span className="agent-label-row">
            {copy.light}
            <small aria-hidden="true">{brightness}%</small>
          </span>
          <input
            ref={light}
            type="range"
            min={5}
            max={100}
            value={brightness}
            aria-label={copy.light}
            aria-valuetext={`${brightness}%`}
            onChange={event => hold(event.target.valueAsNumber)}
          />
        </label>
        {choice(
          copy.volume,
          settings.volume,
          copy.volumes,
          volume => send({ volume }),
          settings.muted ? copy.muted : undefined
        )}
        {choice(copy.sleep, settings.sleep, copy.sleeps, sleep => send({ sleep }))}
        <label className="agent-preference">
          {copy.language}
          <select
            className="ui-select"
            value={settings.language ?? ''}
            onChange={event => send({ language: event.target.value as 'zh' | 'en' })}
          >
            {!settings.language && <option value="" disabled hidden />}
            <option value="zh">{copy.languages.zh}</option>
            <option value="en">{copy.languages.en}</option>
          </select>
        </label>
        <label className="agent-preference">
          {copy.animate}
          <input
            type="checkbox"
            checked={!!settings.animate}
            onChange={event => send({ animate: event.target.checked ? 1 : 0 })}
          />
        </label>
      </fieldset>
      <Problem>{problem('set')}</Problem>
    </section>
  );
}

function Face({ text, setup, view, busy, problem }: Part) {
  const [done, setDone] = useState(false);
  const none = !view.state.face.size;
  const sending = view.task === 'face';
  const progress = view.progress ?? 0;
  async function put() {
    setDone(false);
    setDone(await setup.face(async () => (await import('@meetmomo/momo-display/face')).momoFace()));
  }
  return (
    <section className="display-part" aria-labelledby="display-face">
      <h4 id="display-face">{text.face.title}</h4>
      {/* In steps of ten, so that nobody has to listen to every one of them. */}
      <p role="status">
        {sending
          ? text.face.sending(Math.floor(progress * 10) * 10)
          : done
            ? text.face.done
            : none
              ? text.face.none
              : text.face.some}
      </p>
      {sending && <progress value={progress} aria-label={text.face.title} />}
      <Problem>{problem('face')}</Problem>
      <div className="login-actions">
        <button
          type="button"
          className={`btn ${none ? 'primary' : 'secondary'}`}
          disabled={busy}
          onClick={() => void put()}
        >
          {text.face.put}
        </button>
      </div>
    </section>
  );
}
