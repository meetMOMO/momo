import { Stack, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import type { DeviceRecord, Devices, DeviceSettings, LoginRecord } from '@meetmomo/momo-contract';
import { spaced } from '@meetmomo/momo-wording';
import { client } from '../../src/app.ts';
import { Failure } from '../../src/client.ts';
import { complete, ConsentFields, noConsent, outsideReceiver } from '../../src/consent.tsx';
import { devices as text, display, when } from '../../src/text.ts';
import {
  Button,
  Card,
  Field,
  Page,
  Problem,
  Toggle,
  useInFront,
  useLoaded,
  useWork,
  Waiting,
  Words
} from '../../src/ui.tsx';

type Work = ReturnType<typeof useWork>;
// The same refusal means something else for each thing that is asked for. Without a word of its own it is `unavailable`.
type Reasons = Record<string, string>;
type Run = (task: () => Promise<unknown>, reasons?: Reasons) => Promise<boolean>;
const { errors } = text;
const notLinked: Reasons = { not_found: errors.code, changed: errors.receiver, too_many: errors.limited };

// Every login of the account, and the xiaozhi devices with their two switches (MOMO-US-601, 621, 624).
export default function DevicesPage() {
  const router = useRouter();
  const logins = useLoaded<LoginRecord[]>('/sessions');
  const devices = useLoaded<Devices>('/devices');
  const work = useWork();
  const [reasons, setReasons] = useState<Reasons>({});
  const [reloadLogins, reloadDevices] = [logins.reload, devices.reload];
  const reload = useCallback(() => Promise.all([reloadLogins(), reloadDevices()]), [reloadLogins, reloadDevices]);
  // A round display may have been linked on the page that was open in between.
  const seen = useRef(false);
  useInFront(
    useCallback(() => {
      if (seen.current) void reload();
      seen.current = true;
    }, [reload])
  );
  // What is shown may be out of date after a refusal too, so it is read again either way.
  const run: Run = async (task, reasons = {}) => {
    setReasons(reasons);
    const done = await work.run(task);
    await reload();
    return done;
  };
  const state = devices.data;
  const receiver = (state && outsideReceiver(state)) ?? spaced('Momo');
  return (
    <Page>
      <Stack.Screen options={{ title: text.title }} />
      <Words>{text.intro}</Words>
      <Problem error={logins.error ?? devices.error} retry={() => void reload()} />
      {(!logins.data || !state) && !logins.error && !devices.error && <Waiting />}
      {logins.data &&
        state &&
        logins.data.map(login => (
          <Login
            key={login.id}
            login={login}
            device={state.devices.find(({ id }) => id === login.id)}
            memory={!!state.memory}
            receiver={receiver}
            current={state.receiver}
            busy={work.busy}
            run={run}
          />
        ))}
      {work.error && <Words kind="danger">{reasons[work.error.code] ?? errors.unavailable}</Words>}
      <Card>
        <Button kind="plain" label={display.open} onPress={() => router.push('/settings/display')} />
      </Card>
      {state && <Link state={state} run={run} work={work} />}
    </Page>
  );
}

export function Login({
  login,
  device,
  memory,
  receiver,
  current,
  busy,
  run
}: {
  login: LoginRecord;
  device?: DeviceRecord;
  memory: boolean;
  receiver: string;
  current?: string;
  busy: boolean;
  run: Run;
}) {
  const [mode, setMode] = useState<'name' | 'stop'>();
  const [name, setName] = useState(login.name ?? '');
  const path = `/sessions/${login.id}`;
  const change = (settings: DeviceSettings) =>
    void run(() => client.call('PUT', `/devices/${login.id}`, settings), {
      changed: settings.receiver ? errors.receiver : errors.memory
    });
  // One that has ended meanwhile is what was asked for.
  const stop = () =>
    client.call('DELETE', path).catch(error => {
      if (!(error instanceof Failure) || error.code !== 'not_found') throw error;
    });
  return (
    <Card>
      <Words kind="heading">{login.name ?? text.clients[login.client]}</Words>
      <Words kind="note">
        {login.name ? `${text.clients[login.client]} · ` : ''}
        {login.current ? text.current : text.lastUsed(when(login.last_used))}
      </Words>
      {device?.outdated && (
        <>
          <Words kind="danger">{text.outdated(receiver)}</Words>
          <Button label={text.agree} disabled={busy} onPress={() => change({ receiver: current })} />
        </>
      )}
      {device &&
        (['recall', 'remember'] as const).map(name => (
          <Toggle
            key={name}
            label={text[name]}
            hint={text[`${name}Hint`]}
            value={memory && device[name]}
            disabled={busy || !memory}
            onChange={on => change({ [name]: on })}
          />
        ))}
      {device && !memory && <Words kind="note">{text.memoryOff}</Words>}
      {mode === 'name' ? (
        <>
          <Field label={text.name} value={name} onChangeText={setName} maxLength={40} />
          <Button
            label={text.save}
            busy={busy}
            disabled={!name.trim()}
            onPress={() =>
              void run(() => client.call('PUT', path, { name: name.trim() })).then(done => done && setMode(undefined))
            }
          />
          <Button kind="plain" label={text.cancel} onPress={() => setMode(undefined)} />
        </>
      ) : mode === 'stop' ? (
        <>
          <Words accessibilityLiveRegion="polite">{device ? text.unlinkText : text.stopText}</Words>
          <Button
            kind="danger"
            label={device ? text.confirmUnlink : text.confirmStop}
            busy={busy}
            onPress={() => void run(stop)}
          />
          <Button kind="plain" label={text.cancel} onPress={() => setMode(undefined)} />
        </>
      ) : (
        <>
          <Button kind="plain" label={text.rename} disabled={busy} onPress={() => setMode('name')} />
          {!login.current && (
            <Button
              kind="danger"
              label={device ? text.unlink : text.stop}
              disabled={busy}
              onPress={() => setMode('stop')}
            />
          )}
        </>
      )}
    </Card>
  );
}

export function Link({ state, run, work }: { state: Devices; run: Run; work: Work }) {
  const [code, setCode] = useState('');
  const [consent, setConsent] = useState(noConsent);
  const [linked, setLinked] = useState(false);
  const { link } = text;
  if (!state.address)
    return (
      <Card>
        <Words kind="heading">{link.title}</Words>
        <Words>{link.closed}</Words>
      </Card>
    );
  return (
    <Card>
      <Words kind="heading">{link.title}</Words>
      {state.trial && <Words kind="danger">{link.trial}</Words>}
      {link.steps.map((step, index) => (
        <Words key={step}>
          {index + 1}. {step}
        </Words>
      ))}
      <Words kind="note">{link.address}</Words>
      <Words selectable>{state.address}</Words>
      <Field label={link.code} value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} />
      <ConsentFields state={state} value={consent} onChange={setConsent} />
      <Button
        label={work.busy ? link.linking : link.submit}
        busy={work.busy}
        disabled={!/^\d{6}$/.test(code) || !complete(consent)}
        onPress={() =>
          void run(
            () =>
              client.call('POST', '/devices', {
                code,
                name: consent.name.trim(),
                receiver: state.receiver,
                understood: true
              }),
            notLinked
          ).then(done => {
            setLinked(done);
            if (!done) return;
            setCode('');
            setConsent(noConsent);
          })
        }
      />
      {linked && <Words accessibilityLiveRegion="polite">{link.done}</Words>}
    </Card>
  );
}
