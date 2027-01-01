import { Stack } from 'expo-router';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import type { Devices } from '@meetmomo/momo-contract';
import { shownSettings, type DisplaySettings, type SetupTask, type SetupView } from '@meetmomo/momo-display';
import { Choices } from '../../src/choices.tsx';
import { complete, ConsentFields, noConsent } from '../../src/consent.tsx';
import {
  away,
  bond,
  connect,
  enter,
  finder,
  giveFace,
  leave,
  link,
  named,
  obstacles,
  sentence,
  setup
} from '../../src/display.ts';
import { devices as wording, display as text, own } from '../../src/text.ts';
import {
  Button,
  Card,
  Field,
  Page,
  Problem,
  Stepper,
  Toggle,
  useInFront,
  useLoaded,
  Waiting,
  Words
} from '../../src/ui.tsx';

// Setting up a round display over Bluetooth (MOMO-US-627). Opening the page starts nothing, because a link from
// elsewhere can do that too: searching and connecting each wait for a tap.
export default function DisplayPage() {
  const view = useSyncExternalStore(setup.subscribe, setup.view);
  const devices = useLoaded<Devices>('/devices');
  const last = useRef('');
  useInFront(
    useCallback(() => {
      const listener = AppState.addEventListener('change', state => state === 'background' && away());
      return () => {
        listener.remove();
        leave();
      };
    }, [])
  );
  const open = (key: string) => {
    last.current = key;
    void connect(key);
  };
  const { step } = view;
  return (
    <Page>
      <Stack.Screen options={{ title: text.title }} />
      {step === 'idle' && <Find devices={devices} open={open} />}
      {step === 'connecting' && (
        <Card>
          <Words accessibilityLiveRegion="polite">{text.connecting}</Words>
          <Waiting />
        </Card>
      )}
      {step === 'taken' && (
        <Card>
          <Words kind="heading">{text.taken.title}</Words>
          <Words>{text.taken.text}</Words>
          {view.problem && <Words kind="danger">{sentence(view.problem)}</Words>}
          <Button label={text.taken.go} busy={!!view.task} onPress={() => void setup.showCode()} />
        </Card>
      )}
      {step === 'code' && <Code view={view} />}
      {step === 'ready' && <Ready view={view} devices={devices} />}
      {step === 'failed' && (
        <Card>
          <Words kind="danger">{sentence(view.problem ?? 'closed')}</Words>
          <Button label={text.again} onPress={() => open(last.current)} />
        </Card>
      )}
      {step !== 'idle' && (
        <Button kind="plain" label={step === 'failed' ? text.search : text.disconnect} onPress={leave} />
      )}
    </Page>
  );
}

type Loaded = ReturnType<typeof useLoaded<Devices>>;
function Find({ devices, open }: { devices: Loaded; open: (key: string) => void }) {
  const { look, nearby } = useSyncExternalStore(finder.subscribe, finder.view);
  const busy = look === 'asking' || look === 'searching';
  const oldAndroid = Platform.OS === 'android' && Platform.Version < 31;
  return (
    <>
      <Words>{text.intro}</Words>
      <Words kind="note">{text.permission}</Words>
      {oldAndroid && <Words kind="note">{own.display.oldAndroid}</Words>}
      <Problem error={devices.error} retry={() => void devices.reload()} />
      <Button
        label={look === 'searching' ? text.searching : text.search}
        busy={busy}
        onPress={() => {
          // One that was linked a moment ago shows its name.
          void devices.reload();
          void finder.search();
        }}
      />
      {obstacles[look] && <Words kind="danger">{obstacles[look]}</Words>}
      {look === 'denied' && <Button kind="plain" label={text.settings} onPress={() => void Linking.openSettings()} />}
      {look === 'done' && !nearby.length && <Words accessibilityLiveRegion="polite">{text.none}</Words>}
      {!!nearby.length && (
        <Card>
          <Words kind="heading">{text.nearby}</Words>
          {named(nearby, devices.data?.devices).map(({ key, label }) => (
            <Button key={key} kind="plain" label={label} onPress={() => open(key)} />
          ))}
        </Card>
      )}
    </>
  );
}

// Seconds until then, looked at once a second.
function useLeft(until = 0) {
  const seconds = () => Math.max(0, Math.ceil((until - Date.now()) / 1000));
  const [, look] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => look(n => n + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return seconds();
}
function Code({ view }: { view: SetupView }) {
  const [digits, setDigits] = useState('');
  const [checking, setChecking] = useState(false);
  const left = useLeft(view.until);
  // Nobody can look at the display and try again once the time is over.
  const problem = !left && view.problem === 'code' ? undefined : view.problem;
  function submit() {
    setChecking(true);
    // The arithmetic keeps JavaScript busy for a moment. The page has to say so first.
    setTimeout(
      () =>
        void enter(digits).finally(() => {
          setChecking(false);
          setDigits('');
        }),
      50
    );
  }
  return (
    <Card>
      <Words kind="heading">{text.code.title}</Words>
      <Words>{text.code.text}</Words>
      {problem && !checking && <Words kind="danger">{sentence(problem)}</Words>}
      {!left && !checking ? (
        !problem && <Words accessibilityLiveRegion="polite">{text.code.expired}</Words>
      ) : (
        <>
          <Field
            label={text.code.field}
            value={digits}
            onChangeText={next => setDigits(next.replace(/\D/g, ''))}
            keyboardType="number-pad"
            maxLength={6}
            autoFocus
          />
          <Words kind="note">{text.code.left(left)}</Words>
          <Button
            label={checking ? text.code.checking : text.code.submit}
            busy={checking || !!view.task}
            disabled={digits.length !== 6}
            onPress={submit}
          />
        </>
      )}
      {/* Always there: somebody may have touched the display, and then it hides them. */}
      <Button
        kind={left ? 'plain' : undefined}
        label={text.code.again}
        busy={!checking && !!view.task}
        disabled={checking}
        onPress={() => {
          setDigits('');
          void setup.showCode();
        }}
      />
    </Card>
  );
}

type Run = (task: SetupTask, work: () => Promise<boolean>) => Promise<boolean>;
type Part = { view: SetupView; run: Run; problem: (...tasks: SetupTask[]) => ReactNode };
function Ready({ view, devices }: { view: SetupView; devices: Loaded }) {
  // What was done last here, so that a problem shows up next to it.
  const [task, setTask] = useState<SetupTask>();
  // Decided once: the cards must not change places while the display gets online.
  const [offline] = useState(view.state?.wifi.state !== 'online');
  const run: Run = (next, work) => {
    setTask(next);
    return work();
  };
  const problem: Part['problem'] = (...tasks) =>
    view.problem && task && tasks.includes(task) && <Words kind="danger">{sentence(view.problem, task)}</Words>;
  const part = { view, run, problem };
  const wifi = <Wifi key="wifi" {...part} />;
  return (
    <>
      <Words kind="title">{view.device?.name ?? text.other}</Words>
      {offline && wifi}
      <Link {...part} devices={devices} />
      <Screen {...part} />
      <Face {...part} />
      {!offline && wifi}
    </>
  );
}

function Wifi({ view, run, problem }: Part) {
  const { state, networks, task } = view;
  const { wifi } = state!;
  const online = wifi.state === 'online';
  const [name, setName] = useState('');
  const [secret, setSecret] = useState('');
  const [mode, setMode] = useState<'join' | 'leave' | undefined>(online ? undefined : 'join');
  return (
    <Card>
      <Words kind="heading">{text.wifi.title}</Words>
      <Words accessibilityLiveRegion="polite">
        {wifi.state === 'online' ? text.wifi.online(wifi.name ?? '') : text.wifi[wifi.state]}
      </Words>
      {mode === 'leave' ? (
        <>
          <Words>{text.wifi.leaveTitle}</Words>
          <Words kind="note">{text.wifi.leaveText}</Words>
          <Button
            kind="danger"
            label={text.wifi.leave}
            busy={!!task}
            onPress={() => void run('leave', setup.leave).then(done => setMode(done ? 'join' : undefined))}
          />
          <Button kind="plain" label={wording.cancel} onPress={() => setMode(undefined)} />
        </>
      ) : (
        <>
          <Button
            kind="plain"
            label={task === 'scan' ? text.wifi.scanning : text.wifi.scan}
            busy={!!task}
            onPress={() => {
              setMode('join');
              void run('scan', setup.scan);
            }}
          />
          {mode === 'join' && (
            <>
              {networks && !networks.length && <Words>{text.wifi.empty}</Words>}
              {!!networks?.length && (
                <Choices
                  label={text.wifi.choose}
                  options={networks.map(network => [network, network] as const)}
                  value={name}
                  onChange={setName}
                />
              )}
              <Field
                label={text.wifi.name}
                value={name}
                onChangeText={setName}
                maxLength={32}
                autoCapitalize="none"
                autoCorrect={false}
              />
              {/* A password manager would put the app away to open its own window, and that ends the connection. */}
              <Field
                label={text.wifi.secret}
                value={secret}
                onChangeText={setSecret}
                maxLength={63}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="off"
                importantForAutofill="no"
              />
              <Words kind="note">{text.wifi.hint}</Words>
              {task === 'join' && <Words accessibilityLiveRegion="polite">{text.wifi.trying}</Words>}
              <Button
                label={text.wifi.join}
                busy={!!task}
                disabled={!name.trim() || secret.length < 8}
                onPress={() =>
                  void run('join', () => setup.join(name, secret)).then(done => {
                    if (!done) return;
                    setSecret('');
                    setMode(undefined);
                  })
                }
              />
            </>
          )}
          {wifi.state !== 'off' && (
            <Button kind="danger" label={text.wifi.leave} disabled={!!task} onPress={() => setMode('leave')} />
          )}
        </>
      )}
      {problem('scan', 'join', 'leave')}
    </Card>
  );
}

function Link({ view, run, problem, devices }: Part & { devices: Loaded }) {
  const [handed, setHanded] = useState(false);
  const [consent, setConsent] = useState(noConsent);
  const how = bond(view, handed);
  const state = devices.data;
  const asks = how === 'unlinked' || how === 'failed' || how === 'taken';
  return (
    <Card>
      <Words kind="heading">{text.account.title}</Words>
      <Words kind={how === 'failed' ? 'danger' : 'body'} accessibilityLiveRegion="polite">
        {how === 'taken' ? text.taken.title : text.account[how]}
      </Words>
      {asks && <Problem error={devices.error} retry={() => void devices.reload()} />}
      {asks && state && (
        <>
          {state.trial && <Words kind="danger">{wording.link.trial}</Words>}
          <ConsentFields state={state} value={consent} onChange={setConsent} />
          <Button
            label={view.task === 'link' ? text.account.linking : text.account.link}
            busy={!!view.task}
            disabled={!complete(consent)}
            onPress={() =>
              void run('link', () => link(consent.name.trim(), state.receiver)).then(done => {
                setHanded(done);
                // Somebody else may get the recordings now. Then it is read and agreed to again.
                if (done) return;
                setConsent(before => ({ ...before, understood: false }));
                void devices.reload();
              })
            }
          />
        </>
      )}
      {problem('link')}
    </Card>
  );
}

const muted = 'muted';
const numbered = (names: string[]) => names.map((name, index) => [String(index), name] as const);
function Screen({ view, run, problem }: Part) {
  const settings = shownSettings({ ...view, state: view.state! });
  // Changes wait for each other, everything else has to be over first.
  const disabled = !!view.task && view.task !== 'set';
  const change = (next: Partial<DisplaySettings>) => void run('set', () => setup.change(next));
  return (
    <Card>
      <Words kind="heading">{text.screen.title}</Words>
      <Stepper
        label={text.screen.light}
        value={settings.light}
        min={5}
        max={100}
        step={10}
        unit="%"
        disabled={disabled}
        onChange={light => change({ light })}
      />
      <Choices
        label={text.screen.volume}
        // Only a voice makes it silent, so that is no choice here. Any other one ends it.
        options={[...(settings.muted ? [[muted, text.screen.muted] as const] : []), ...numbered(text.screen.volumes)]}
        value={settings.muted ? muted : String(settings.volume)}
        disabled={disabled}
        onChange={volume => volume !== muted && change({ volume: Number(volume) as DisplaySettings['volume'] })}
      />
      <Choices
        label={text.screen.sleep}
        options={numbered(text.screen.sleeps)}
        value={String(settings.sleep)}
        disabled={disabled}
        onChange={sleep => change({ sleep: Number(sleep) as DisplaySettings['sleep'] })}
      />
      <Toggle
        label={text.screen.animate}
        value={!!settings.animate}
        disabled={disabled}
        onChange={animate => change({ animate: animate ? 1 : 0 })}
      />
      <Choices
        label={text.screen.language}
        options={[
          ['zh', text.screen.languages.zh],
          ['en', text.screen.languages.en]
        ]}
        value={settings.language}
        disabled={disabled}
        onChange={language => change({ language })}
      />
      {problem('set')}
    </Card>
  );
}

function Face({ view, run, problem }: Part) {
  const [done, setDone] = useState(false);
  const percent = Math.round((view.progress ?? 0) * 100);
  const sending = view.task === 'face';
  return (
    <Card>
      <Words kind="heading">{text.face.title}</Words>
      <Words>{view.state!.face.size ? text.face.some : text.face.none}</Words>
      {sending ? (
        <Words accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: percent }}>
          {text.face.sending(percent)}
        </Words>
      ) : (
        <Button
          kind="plain"
          label={text.face.put}
          disabled={!!view.task}
          onPress={() => {
            setDone(false);
            void run('face', giveFace).then(setDone);
          }}
        />
      )}
      {done && !sending && <Words accessibilityLiveRegion="polite">{text.face.done}</Words>}
      {problem('face')}
    </Card>
  );
}
