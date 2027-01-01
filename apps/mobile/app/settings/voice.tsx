import { Stack } from 'expo-router';
import { useCallback, useState } from 'react';
import { AccessibilityInfo, Alert, AppState, FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Channels, Voice, VoiceGroup, Voices } from '@meetmomo/momo-contract';
import { languageName } from '@meetmomo/momo-wording';
import { client, current, hasPassword, reloadAccount, saveAgent, useApp } from '../../src/app.ts';
import { Choices } from '../../src/choices.tsx';
import { Failure } from '../../src/client.ts';
import { serviceName } from '../../src/receivers.tsx';
import { agent, failed, language, own } from '../../src/text.ts';
import { Button, Field, inPlace, Problem, useColors, useInFront, useWork, Waiting, Words } from '../../src/ui.tsx';

const text = agent.voices;
const kinds = ['zh', 'yue', 'en', 'other'] as const;
type Kind = (typeof kinds)[number];
const speakers = ['all', 'woman', 'man', 'child'] as const;
const kindOf = ({ language }: Voice): Kind => kinds.find(kind => kind === language) ?? 'other';
const details = (voice: Voice) =>
  [kindOf(voice) === 'other' && languageName(language, voice.language), voice.description].filter(Boolean).join(' · ');
const serviceOf = (id: string) => id.split('/')[0];
// The address that gets the text of replies now. None while reading aloud is off.
const receiverIn = ({ speech, available }: Channels) => (speech ? available.speechReceiver : undefined);

// Which voice reads replies aloud, when outside services do that (MOMO-US-411). There are several hundred. One that is
// picked holds at once, and where the text goes from then on is said before.
export default function VoicePage() {
  const colors = useColors();
  const { bottom } = useSafeAreaInsets();
  const app = useApp();
  const [list, setList] = useState<Voices>();
  const [receiver, setReceiver] = useState<string>();
  // The voice was changed, and reading aloud went off with that.
  const [silent, setSilent] = useState(false);
  const [service, setService] = useState<VoiceGroup['service']>();
  const [kind, setKind] = useState<Kind>();
  const [speaker, setSpeaker] = useState<(typeof speakers)[number]>('all');
  const [search, setSearch] = useState('');
  const reading = useWork();
  const { busy, error, run } = useWork();
  const read = reading.run;
  const load = useCallback(
    () =>
      void read(async () => {
        const [voices, channels] = await Promise.all([
          client.call<Voices>('GET', '/voices'),
          client.call<Channels>('GET', '/channels'),
          reloadAccount()
        ]);
        setReceiver(receiverIn(channels));
        setList(voices);
      }),
    [read]
  );
  useInFront(
    useCallback(() => {
      load();
      // Reading aloud may have been switched in the browser meanwhile.
      const listener = AppState.addEventListener('change', state => state === 'active' && load());
      return () => listener.remove();
    }, [load])
  );

  const groups = list?.groups ?? [];
  const inUse = groups.find(({ service }) => service === serviceOf(list!.selected));
  const group = groups.find(group => group.service === service) ?? inUse ?? groups[0];
  const voices = group?.voices ?? [];
  const reader = inUse?.voices.find(({ id }) => id === list!.selected);
  const present = kinds.filter(kind => voices.some(voice => kindOf(voice) === kind));
  const start = group === inUse && reader ? kindOf(reader) : language === 'en' ? 'en' : 'zh';
  const shownKind = [kind, start].find(wanted => wanted && present.includes(wanted)) ?? present[0];
  const wanted = search.trim().toLowerCase();
  // A search looks through every language, so nobody has to guess where a voice is filed.
  const shown = voices.filter(
    voice =>
      (speaker === 'all' || voice.speaker === speaker) &&
      (wanted
        ? `${voice.name} ${details(voice)} ${voice.id}`.toLowerCase().includes(wanted)
        : kindOf(voice) === shownKind)
  );

  // `agreed`: the user has read that the text of replies goes to this service from now on.
  const change = (voice: Voice, group: VoiceGroup, agreed: boolean) =>
    void run(async () => {
      AccessibilityInfo.announceForAccessibility(text.saving);
      setSilent(false);
      // How things stand now. Something may have been switched elsewhere, or the answer to a try before got lost.
      const [channels] = await Promise.all([client.call<Channels>('GET', '/channels'), reloadAccount()]);
      const before = receiverIn(channels);
      setReceiver(before);
      // Without their word the server would switch reading aloud off.
      if (before && before !== group.receiver && !agreed) return pick(voice, group, before);
      const saved = current().account?.agent;
      if (!saved) throw new Failure('refused', false);
      const { name, description, style, version } = saved;
      // With what is saved, never with what is still being typed on the page before.
      const edit = { name, description, style, version, voice: voice.id };
      try {
        await saveAgent(before ? { ...edit, speechReceiver: group.receiver } : edit);
      } catch (error) {
        // A clear no means that the page shows something old.
        if (error instanceof Failure && !error.retry) load();
        throw error;
      }
      setList(list => list && { ...list, selected: voice.id });
      AccessibilityInfo.announceForAccessibility(text.current);
      if (!before) return;
      // The service may have another address than the one that was shown. Then reading aloud is off now.
      const after = await client.call<Channels>('GET', '/channels').then(receiverIn, () => group.receiver);
      setReceiver(after);
      setSilent(!after);
    });
  function pick(voice: Voice, group: VoiceGroup, before = receiver) {
    // With reading aloud on, a voice of the same service changes nothing about where the text goes.
    const moves = !!before && before !== group.receiver;
    const service = serviceName(group.service);
    const host = group.receiver.split('/')[2] ?? group.receiver;
    Alert.alert(
      text.picked(voice.name, service),
      before && !moves ? undefined : (moves ? text.moved : text.receiver)(service, host),
      [
        { text: text.cancel, style: 'cancel' },
        { text: moves ? text.agree : text.use, onPress: () => change(voice, group, moves) }
      ]
    );
  }
  const failure = error && (error.code === 'invalid_request' ? own.agent.gone : failed(error));
  const problem = failure ?? (silent && !receiver ? own.agent.silent : undefined);
  return (
    <View style={[styles.fill, { backgroundColor: colors.page }]}>
      <Stack.Screen options={{ title: text.title }} />
      {(busy || problem) && (
        // In sight however far down the list is.
        <View style={[styles.strip, { borderColor: colors.line, backgroundColor: colors.surface }]}>
          {busy ? (
            <Words {...inPlace}>{text.saving}</Words>
          ) : (
            <Words {...inPlace} kind="danger">
              {problem}
            </Words>
          )}
        </View>
      )}
      <FlatList
        data={shown}
        keyExtractor={({ id }) => id}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.list, { paddingBottom: 24 + bottom }]}
        ListHeaderComponent={
          <View style={styles.top}>
            <Words>{own.agent.voices}</Words>
            {/* The page needs a password, which an account that came with Apple has none of. */}
            {hasPassword(app) && <Words kind="note">{own.agent.sample}</Words>}
            <Problem error={reading.error} retry={load} />
            {!list && !reading.error && <Waiting />}
            {reader && (
              <Words>
                {text.current} · {reader.name} · {serviceName(inUse!.service)}
              </Words>
            )}
            {groups.length > 1 && (
              <Choices
                label={text.services}
                options={groups.map(({ service }) => [service, serviceName(service)] as const)}
                value={group?.service}
                onChange={service => {
                  setService(service);
                  setKind(undefined);
                }}
              />
            )}
            {group?.unavailable && (
              <View style={styles.top}>
                <Words>{text.unavailable}</Words>
                <Button kind="plain" label={own.retry} onPress={load} />
              </View>
            )}
            {voices.length > 0 && (
              <Field
                label={text.search}
                placeholder={text.searchHint}
                value={search}
                onChangeText={setSearch}
                autoCapitalize="none"
                autoCorrect={false}
                clearButtonMode="while-editing"
              />
            )}
            {present.length > 1 && !wanted && (
              <Choices
                label={text.language}
                options={present.map(kind => [kind, text.languages[kind]] as const)}
                value={shownKind}
                onChange={kind => setKind(kind)}
              />
            )}
            {voices.length > 0 && (
              <Choices
                label={text.speaker}
                options={speakers.map(who => [who, text.speakers[who]] as const)}
                value={speaker}
                onChange={who => setSpeaker(who)}
              />
            )}
            {voices.length > 0 && !shown.length && <Words>{text.empty}</Words>}
          </View>
        }
        renderItem={({ item }) => {
          const used = item.id === list!.selected;
          const about = [used && text.current, details(item)].filter(Boolean).join(' · ');
          return (
            <Pressable
              accessibilityRole="radio"
              accessibilityLabel={`${item.name}${about ? ` · ${about}` : ''}`}
              accessibilityState={{ checked: used, disabled: busy }}
              disabled={busy || used}
              onPress={() => pick(item, group!)}
              style={[
                styles.voice,
                { backgroundColor: colors.surface, borderColor: used ? colors.accent : colors.line },
                busy && styles.resting,
                used && styles.used
              ]}
            >
              <Words>{item.name}</Words>
              {about && <Words kind="note">{about}</Words>}
            </Pressable>
          );
        }}
      />
    </View>
  );
}
const styles = StyleSheet.create({
  fill: { flex: 1 },
  strip: { paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: 1 },
  list: { padding: 16, gap: 10 },
  top: { gap: 14, marginBottom: 6 },
  voice: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 2, minHeight: 48 },
  used: { borderWidth: 2 },
  resting: { opacity: 0.5 }
});
