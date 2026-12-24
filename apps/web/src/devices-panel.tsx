import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { DeviceRecord, Devices, DeviceSettings, ExternalService, LoginRecord } from '@meetmomo/momo-contract';
import { api, RequestError } from './chat-api';
import { devicesCopy } from './devices-copy';
import { serviceNames, spaced, type UiLanguage } from './i18n';

type Failure = keyof (typeof devicesCopy)['zh-CN']['errors'];
type State = { logins: LoginRecord[]; devices: Devices };

// Every login of the account, and the xiaozhi devices among them (MOMO-US-601, 621, 624). A device is linked here with
// the digits from its own screen.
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
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<State>();
  const [error, setError] = useState<Failure>();
  const [busy, setBusy] = useState(false);
  const [linked, setLinked] = useState(false);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  const failed = useCallback(
    (e: unknown, otherwise: Failure) => {
      if (e instanceof RequestError && e.status === 401) return expire();
      setError(otherwise);
    },
    [expire]
  );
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
  const service = (receiver?: string) =>
    receiver && receiver !== 'momo'
      ? spaced(serviceNames[language][receiver as ExternalService] ?? receiver)
      : undefined;
  const receiver = service(state?.devices.receiver);

  async function act(work: () => Promise<unknown>, reason: (status?: number) => Failure = () => 'unavailable') {
    if (busy) return false;
    setBusy(true);
    setError(undefined);
    setLinked(false);
    try {
      await work();
      await load();
      return true;
    } catch (e) {
      failed(e, reason(e instanceof RequestError ? e.status : undefined));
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
      status => (status === 409 ? 'receiver' : status === 429 ? 'limited' : status === 404 ? 'code' : 'unavailable')
    );
    if (!done) return;
    form.reset();
    setLinked(true);
  }
  return (
    <dialog
      className="agent-panel devices-panel"
      lang={language}
      ref={dialog}
      aria-labelledby="devices-title"
      aria-describedby="devices-intro"
      onCancel={event => {
        event.preventDefault();
        if (!busy) close();
      }}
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
        {linked && <p role="status">{text.link.done}</p>}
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
          <form className="device-link" onSubmit={link}>
            <h3>{text.link.title}</h3>
            {!state.devices.address ? (
              <p>{text.link.closed}</p>
            ) : (
              <fieldset disabled={busy}>
                {state.devices.trial && <p className="agent-alert">{text.link.trial}</p>}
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
                <label className="agent-field">
                  {text.link.name}
                  <input name="name" required maxLength={40} placeholder={text.link.namePlaceholder} />
                </label>
                <ul className="device-terms">
                  {text.link.terms(receiver).map(term => (
                    <li key={term}>{term}</li>
                  ))}
                </ul>
                <label className="device-switch">
                  <input type="checkbox" required />
                  <span>{text.link.agree}</span>
                </label>
                <button className="btn primary">{busy ? text.link.linking : text.link.submit}</button>
              </fieldset>
            )}
          </form>
        )}
      </div>
    </dialog>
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
  const [mode, setMode] = useState<'name' | 'stop'>();
  const label = login.name ?? text.clients[login.client];
  const time = new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(login.last_used)
  );
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await rename(String(new FormData(event.currentTarget).get('name')))) setMode(undefined);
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
      {mode === 'name' ? (
        <form className="login-actions" onSubmit={save}>
          <input name="name" aria-label={text.name} required maxLength={40} defaultValue={login.name ?? ''} />
          <button className="btn primary" disabled={busy}>
            {text.save}
          </button>
          <button type="button" className="btn secondary" onClick={() => setMode(undefined)}>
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
            onClick={() => setMode('name')}
          >
            {text.rename}
          </button>
          {!login.current &&
            (mode === 'stop' ? (
              <>
                <button type="button" className="btn primary" disabled={busy} onClick={stop}>
                  {device ? text.confirmUnlink : text.confirmStop}
                </button>
                <button type="button" className="btn secondary" onClick={() => setMode(undefined)}>
                  {text.cancel}
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn secondary"
                aria-label={`${device ? text.unlink : text.stop} · ${label}`}
                disabled={busy}
                onClick={() => setMode('stop')}
              >
                {device ? text.unlink : text.stop}
              </button>
            ))}
        </div>
      )}
    </li>
  );
}
