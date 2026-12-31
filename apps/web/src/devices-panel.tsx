import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Bluetooth, X } from 'lucide-react';
import type { DeviceRecord, Devices, DeviceSettings, LoginRecord } from '@meetmomo/momo-contract';
import { displayCopy } from '@meetmomo/momo-wording';
import { api, RequestError } from './chat-api';
import { DeviceConsent, outsideReceiver } from './device-consent';
import { devicesCopy } from './devices-copy';
import { Modal, notify, useAsk } from './overlays';
import { spaced, type UiLanguage } from './i18n';

type Failure = keyof (typeof devicesCopy)['zh-CN']['errors'];
type State = { logins: LoginRecord[]; devices: Devices };

// Every login of the account, and the xiaozhi devices among them (MOMO-US-601, 621, 624). A device is linked here with
// the digits from its own screen, a round display also over Bluetooth (MOMO-US-627).
export function DevicesPanel({
  language,
  expire,
  close
}: {
  language: UiLanguage;
  expire: () => void;
  close: () => void;
}) {
  const text = devicesCopy[language];
  const [state, setState] = useState<State>();
  const [error, setError] = useState<Failure>();
  // Why the last device could not be linked.
  const [unlinked, setUnlinked] = useState<Failure>();
  const [busy, setBusy] = useState(false);
  // Loaded when it is first opened: it brings the encryption for the connection along.
  const [display, setDisplay] = useState<typeof import('./display-panel')>();
  // The form says for itself what is wrong with it. What a switch or a button could not do is said in passing.
  function failed(e: unknown, otherwise: Failure, report: (error: Failure) => void = setError) {
    if (e instanceof RequestError && e.status === 401) return expire();
    report(otherwise);
  }
  const load = useCallback(async () => {
    const [logins, devices] = await Promise.all([api<LoginRecord[]>('/sessions'), api<Devices>('/devices')]);
    setState({ logins, devices });
  }, []);
  useEffect(() => {
    // The page redraws its callbacks. Loading once is enough.
    let gone = false;
    load().catch(e => {
      if (!gone) failed(e, 'load');
    });
    return () => {
      gone = true;
    };
  }, []);
  const receiver = outsideReceiver(language, state?.devices.receiver);
  const openDisplay = () => import('./display-panel').then(setDisplay, () => notify.failed(text.errors.unavailable));

  async function act(
    work: () => Promise<unknown>,
    reason: (status?: number) => Failure = () => 'unavailable',
    report: (error: Failure) => void = error => notify.failed(text.errors[error])
  ) {
    if (busy) return false;
    setBusy(true);
    setError(undefined);
    setUnlinked(undefined);
    try {
      await work();
      await load();
      return true;
    } catch (e) {
      failed(e, reason(e instanceof RequestError ? e.status : undefined), report);
      // What is shown may be out of date.
      await load().catch(() => {});
      return false;
    } finally {
      setBusy(false);
    }
  }
  const change = (id: string, settings: DeviceSettings) =>
    act(
      () => api(`/devices/${id}`, 'PUT', settings),
      status => (status === 409 ? (settings.receiver ? 'receiver' : 'memory') : 'unavailable')
    );
  async function link(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const body = {
      code: String(data.get('code')),
      name: String(data.get('name')),
      receiver: state!.devices.receiver,
      understood: true
    };
    const done = await act(
      () => api('/devices', 'POST', body),
      status => (status === 409 ? 'receiver' : status === 429 ? 'limited' : status === 404 ? 'code' : 'unavailable'),
      setUnlinked
    );
    if (!done) return;
    form.reset();
    notify.done(text.link.done);
  }
  return (
    <>
      <Modal
        className="agent-panel devices-panel"
        aria-labelledby="devices-title"
        aria-describedby="devices-intro"
        busy={busy}
        close={close}
      >
        <div className="agent-heading">
          <img src="/momo.svg" alt="" width="26" />
          <h2 id="devices-title">{text.title}</h2>
          <button type="button" aria-label={text.close} onClick={close}>
            <X size={19} />
          </button>
        </div>
        <div className="agent-body">
          <p id="devices-intro">{text.intro}</p>
          {error && (
            <p className="agent-alert" role="alert">
              {text.errors[error]}
            </p>
          )}
          {!state && !error && <p>{text.loading}</p>}
          <ul className="login-list">
            {state?.logins.map(login => (
              <Login
                key={login.id}
                login={login}
                device={state.devices.devices.find(({ id }) => id === login.id)}
                memory={!!state.devices.memory}
                receiver={receiver ?? spaced('Momo')}
                language={language}
                busy={busy}
                rename={name => act(() => api(`/sessions/${login.id}`, 'PUT', { name }))}
                stop={() => act(() => api(`/sessions/${login.id}`, 'DELETE'))}
                change={settings => change(login.id, settings)}
                agree={() => change(login.id, { receiver: state.devices.receiver })}
              />
            ))}
          </ul>
          {state && (
            <div className="device-link">
              <button type="button" className="btn secondary" onClick={openDisplay}>
                <Bluetooth size={16} aria-hidden />
                {displayCopy[language].open}
              </button>
            </div>
          )}
          {state && (
            <form className="device-link" onSubmit={link}>
              <h3>{text.link.title}</h3>
              {!state.devices.address ? (
                <p>{text.link.closed}</p>
              ) : (
                <DeviceConsent
                  devices={state.devices}
                  language={language}
                  busy={busy}
                  error={unlinked && text.errors[unlinked]}
                  submit={text.link.submit}
                >
                  <ol>
                    {text.link.steps.map(step => (
                      <li key={step}>{step}</li>
                    ))}
                  </ol>
                  <p>
                    {text.link.address}
                    <code>{state.devices.address}</code>
                  </p>
                  <label className="agent-field">
                    {text.link.code}
                    <input name="code" required inputMode="numeric" autoComplete="off" pattern="\d{6}" maxLength={6} />
                  </label>
                </DeviceConsent>
              )}
            </form>
          )}
        </div>
      </Modal>
      {display && state && (
        <display.DisplayPanel
          devices={state.devices}
          language={language}
          expire={expire}
          reload={() => load().catch(e => failed(e, 'load', () => {}))}
          close={() => setDisplay(undefined)}
        />
      )}
    </>
  );
}

function Login({
  login,
  device,
  memory,
  receiver,
  language,
  busy,
  rename,
  stop,
  change,
  agree
}: {
  login: LoginRecord;
  device?: DeviceRecord;
  memory: boolean;
  receiver: string;
  language: UiLanguage;
  busy: boolean;
  rename: (name: string) => Promise<boolean>;
  stop: () => void;
  change: (settings: DeviceSettings) => void;
  agree: () => void;
}) {
  const text = devicesCopy[language];
  const [naming, setNaming] = useState(false);
  const ask = useAsk();
  const label = login.name ?? text.clients[login.client];
  const time = new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(login.last_used)
  );
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await rename(String(new FormData(event.currentTarget).get('name')))) setNaming(false);
  }
  async function end() {
    const sure = await ask({
      title: device ? text.unlinkTitle(label) : text.stopTitle(label),
      text: device ? text.unlinkText : text.stopText,
      confirm: device ? text.confirmUnlink : text.confirmStop,
      cancel: text.cancel,
      danger: true
    });
    if (sure) stop();
  }
  return (
    <li data-client={login.client}>
      <strong>{label}</strong>
      <p>
        {login.name ? `${text.clients[login.client]} · ` : ''}
        {login.current ? text.current : text.lastUsed(time)}
      </p>
      {device?.outdated && (
        <p className="agent-alert">
          {text.outdated(receiver)}
          <button type="button" className="btn secondary" disabled={busy} onClick={agree}>
            {text.agree}
          </button>
        </p>
      )}
      {device && (
        <fieldset disabled={busy || !memory}>
          {(['recall', 'remember'] as const).map(name => (
            <label className="device-switch" key={name}>
              <input
                type="checkbox"
                checked={memory && device[name]}
                onChange={event => change({ [name]: event.target.checked })}
              />
              <span>
                {text[name]}
                <small>{text[`${name}Hint`]}</small>
              </span>
            </label>
          ))}
          {!memory && <small>{text.memoryOff}</small>}
        </fieldset>
      )}
      {naming ? (
        <form className="login-actions" onSubmit={save}>
          <input name="name" aria-label={text.name} required maxLength={40} defaultValue={login.name ?? ''} />
          <button className="btn primary" disabled={busy}>
            {text.save}
          </button>
          <button type="button" className="btn secondary" onClick={() => setNaming(false)}>
            {text.cancel}
          </button>
        </form>
      ) : (
        <div className="login-actions">
          <button
            type="button"
            className="btn secondary"
            aria-label={`${text.rename} · ${label}`}
            disabled={busy}
            onClick={() => setNaming(true)}
          >
            {text.rename}
          </button>
          {!login.current && (
            <button
              type="button"
              className="btn secondary"
              aria-label={`${device ? text.unlink : text.stop} · ${label}`}
              disabled={busy}
              onClick={() => void end()}
            >
              {device ? text.unlink : text.stop}
            </button>
          )}
        </div>
      )}
    </li>
  );
}
