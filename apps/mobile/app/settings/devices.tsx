import { Stack } from 'expo-router';
import { useState } from 'react';
import type { DeviceRecord, Devices, ExternalService, LoginRecord } from '@meetmomo/momo-contract';
import { spaced } from '@meetmomo/momo-wording';
import { client } from '../../src/app.ts';
import type { Failure } from '../../src/client.ts';
import { serviceName } from '../../src/receivers.tsx';
import { devices as text, when } from '../../src/text.ts';
import { Button, Card, Field, Page, Problem, Toggle, useLoaded, useWork, Waiting, Words } from '../../src/ui.tsx';

type Work = ReturnType<typeof useWork>;

// Every login of the account, and the xiaozhi devices with their two switches (MOMO-US-601, 621, 624).
export default function DevicesPage() {
  const logins = useLoaded<LoginRecord[]>('/sessions');
  const devices = useLoaded<Devices>('/devices');
  const work = useWork();
  const reload = () => Promise.all([logins.reload(), devices.reload()]);
  // What is shown may be out of date after a refusal too, so it is read again either way.
  const run = async (task: () => Promise<unknown>) => {
    const done = await work.run(task);
    await reload();
    return done;
  };
  const state = devices.data;
  const receiver =
    state?.receiver &&
    (state.receiver === 'momo' ? spaced('Momo') : spaced(serviceName(state.receiver as ExternalService)));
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
            receiver={receiver ?? spaced('Momo')}
            current={state.receiver}
            busy={work.busy}
            run={run}
          />
        ))}
      {work.error && <Words kind="danger">{explain(work.error)}</Words>}
      {state && (
        <Link state={state} receiver={state.receiver === 'momo' ? undefined : receiver} run={run} work={work} />
      )}
    </Page>
  );
}
const explain = ({ code }: Failure) =>
  code === 'not_found'
    ? text.errors.code
    : code === 'changed'
      ? text.errors.receiver
      : code === 'too_many'
        ? text.errors.limited
        : text.errors.unavailable;

function Login({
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
  run: (task: () => Promise<unknown>) => Promise<boolean>;
}) {
  const [mode, setMode] = useState<'name' | 'stop'>();
  const [name, setName] = useState(login.name ?? '');
  const path = `/sessions/${login.id}`;
  const change = (settings: object) => void run(() => client.call('PUT', `/devices/${login.id}`, settings));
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
          <Button
            kind="danger"
            label={device ? text.confirmUnlink : text.confirmStop}
            busy={busy}
            onPress={() => void run(() => client.call('DELETE', path))}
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

function Link({
  state,
  receiver,
  run,
  work
}: {
  state: Devices;
  receiver?: string;
  run: (task: () => Promise<unknown>) => Promise<boolean>;
  work: Work;
}) {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [understood, setUnderstood] = useState(false);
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
      <Field label={link.name} value={name} onChangeText={setName} placeholder={link.namePlaceholder} maxLength={40} />
      {link.terms(receiver).map(term => (
        <Words key={term}>· {term}</Words>
      ))}
      <Toggle label={link.agree} value={understood} onChange={setUnderstood} />
      <Button
        label={work.busy ? link.linking : link.submit}
        busy={work.busy}
        disabled={!/^\d{6}$/.test(code) || !name.trim() || !understood}
        onPress={() =>
          void run(() =>
            client.call('POST', '/devices', { code, name: name.trim(), receiver: state.receiver, understood: true })
          ).then(done => {
            setLinked(done);
            if (!done) return;
            setCode('');
            setName('');
            setUnderstood(false);
          })
        }
      />
      {linked && <Words accessibilityLiveRegion="polite">{link.done}</Words>}
    </Card>
  );
}
