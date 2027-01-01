import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, Linking, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Channels, ExternalService } from '@meetmomo/momo-contract';
import { voiceEnds, voiceProblems } from '@meetmomo/momo-contract/voice';
import { active, agreed, client, dialed, useApp } from '../../src/app.ts';
import { openLine, type Dial, type Line } from '../../src/line.ts';
import { serviceName } from '../../src/receivers.tsx';
import { microphone, phoneSound } from '../../src/sound.ts';
import { noticeFor, own, ui } from '../../src/text.ts';
import { BelowClock, Button, Problem, useColors, useLoaded, Waiting, Words } from '../../src/ui.tsx';

const text = own.call;
// React Native's WebSocket takes headers as a third argument, which its types do not show.
const dial = ((url: string, headers: Record<string, string>) =>
  new (WebSocket as unknown as new (url: string, protocols: undefined, options: object) => WebSocket)(url, undefined, {
    headers
  })) as unknown as Dial;

// A call (MOMO-US-612). Before the first one the page says who hears the recording, and only then the system asks for
// the microphone.
export default function Call() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: channels, error, reload } = useLoaded<Channels>('/channels');
  const [asked, setAsked] = useState<'yes' | 'no' | 'denied' | 'ready'>();
  // Opened by a link, not by the call button: the microphone waits for a tap here.
  const [tapped] = useState(() => dialed(id));
  const [line, setLine] = useState<Line>();
  const current = useRef<Line>(undefined);
  const receiver = channels?.available.inputReceiver ?? 'momo';

  const gone = useRef(false);
  function connect() {
    // Left while it was still being checked whether to start. Nobody would be there to hang up.
    if (gone.current) return;
    current.current?.end();
    const next = openLine(
      client,
      dial,
      phoneSound(() => current.current),
      { conversation: id, receiver }
    );
    current.current = next;
    setLine(next);
    void next.start();
  }
  async function agree() {
    if ((await microphone.ask()) !== 'granted') return setAsked('denied');
    await agreed.write(receiver);
    setAsked('yes');
    connect();
  }
  // Leaving the page is hanging up, however it comes about.
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      current.current?.end();
    };
  }, []);
  const available = channels?.available.input;
  const begin = useRef(connect);
  begin.current = connect;
  useEffect(() => {
    if (!available || asked) return;
    void (async () => {
      const [before, permission] = await Promise.all([agreed.read(), microphone.state()]);
      // Agreed before, to the same receiver, and the system still allows it.
      if (before?.receiver !== receiver || permission !== 'granted') return setAsked('no');
      if (!tapped) return setAsked('ready');
      setAsked('yes');
      begin.current();
    })();
  }, [available, asked, receiver, tapped]);

  if (line)
    return (
      <Running
        line={line}
        speech={!!channels?.speech}
        again={() => {
          // Another receiver, or a permission that is gone: explained again before anything is recorded.
          if (line.get().ended?.error !== 'recording_consent') return connect();
          setLine(undefined);
          setAsked('no');
          void reload();
        }}
      />
    );
  return (
    <Sheet>
      <Words kind="title">{text.title}</Words>
      <Problem error={error} retry={reload} />
      {!channels && !error && <Waiting />}
      {channels && !available && <Words>{text.unavailable}</Words>}
      {asked === 'no' && (
        <>
          {text.intro(receiver === 'momo' ? undefined : serviceName(receiver as ExternalService)).map(line => (
            <Words key={line}>{line}</Words>
          ))}
          <Button label={text.agree} onPress={() => void agree()} />
        </>
      )}
      {asked === 'ready' && <Button label={text.start} onPress={connect} />}
      {asked === 'denied' && (
        <>
          <Words>{text.denied}</Words>
          <Button label={own.systemSettings} onPress={() => void Linking.openSettings()} />
        </>
      )}
      <Leave />
    </Sheet>
  );
}

export function Running({ line, speech, again }: { line: Line; speech: boolean; again: () => void }) {
  const { phase, song, heard, said, problem, sayAgain, ended } = useSyncExternalStore(line.subscribe, line.get);
  const { account, staff } = useApp();
  // Talking is use too, although nobody touches the screen.
  useEffect(() => void active(), [phase]);
  // Read out by the screen reader once each time it appears.
  useEffect(() => {
    if (sayAgain) AccessibilityInfo.announceForAccessibility(text.sayAgain);
  }, [sayAgain]);
  // Whose voice this is (MOMO-US-013). It is on the page each time, and read out once in a call. A song has none.
  const voiced = phase === 'speaking' && !song;
  const marked = useRef<Line>(undefined);
  useEffect(() => {
    if (!voiced || marked.current === line) return;
    marked.current = line;
    AccessibilityInfo.announceForAccessibility(ui('syntheticVoice'));
  }, [voiced, line]);
  const explained =
    problem && (problem in voiceProblems || problem === 'lost' || problem === 'unsure')
      ? text.problems[problem as keyof typeof text.problems]
      : undefined;
  const why =
    ended &&
    (ended.error in voiceEnds || ended.error in text.ends
      ? text.ends[ended.error as keyof typeof text.ends]
      : own.failures[ended.retry ? 'busy' : 'refused']);
  return (
    <Sheet>
      <Words kind="note">{noticeFor(staff)}</Words>
      <Words kind="title">{account?.agent?.name ?? 'Momo'}</Words>
      <Words kind="heading" accessibilityLiveRegion="polite">
        {ended ? why : text.phases[phase as keyof typeof text.phases]}
      </Words>
      {voiced && <Words kind="note">{ui('syntheticVoice')}</Words>}
      {!speech && !ended && <Words kind="note">{text.speakerOff}</Words>}
      {heard && (
        <Words kind="note">
          {text.you}：{heard}
        </Words>
      )}
      {said && <Words selectable>{said}</Words>}
      {explained && <Words kind="danger">{explained}</Words>}
      {sayAgain && <Words>{text.sayAgain}</Words>}
      <View style={styles.actions}>
        {phase === 'speaking' && <Button kind="plain" label={text.enough} onPress={line.quiet} />}
        {phase === 'paused' ? (
          <Button label={text.resume} onPress={() => void line.resume()} />
        ) : (
          !ended && phase !== 'connecting' && <Button kind="plain" label={text.pause} onPress={line.pause} />
        )}
        {!ended && <Button kind="danger" label={text.hangUp} onPress={line.end} />}
        {ended && ended.error !== 'signed_out' && <Button label={text.again} onPress={again} />}
        {ended && <Leave />}
      </View>
    </Sheet>
  );
}

const Leave = () => {
  const router = useRouter();
  return <Button kind="plain" label={text.close} onPress={router.back} />;
};
function Sheet({ children }: { children: React.ReactNode }) {
  const colors = useColors();
  const { bottom } = useSafeAreaInsets();
  return (
    <BelowClock>
      <ScrollView
        style={{ backgroundColor: colors.page }}
        contentContainerStyle={[styles.sheet, { paddingBottom: bottom + 24 }]}
      >
        {children}
      </ScrollView>
    </BelowClock>
  );
}
const styles = StyleSheet.create({
  sheet: { flexGrow: 1, paddingTop: 24, paddingHorizontal: 20, gap: 16 },
  actions: { marginTop: 'auto', gap: 12, paddingTop: 24 }
});
