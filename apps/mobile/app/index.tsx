import { Redirect, Stack, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, FlatList, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { signupNoticeVersion, type ConversationRecord } from '@meetmomo/momo-contract';
import { client, drafts, reloadAccount, useApp, visited } from '../src/app.ts';
import { follow, type Marks } from '../src/events.ts';
import { access, agreement, contact, devices, noticeFor, own, ui, when } from '../src/text.ts';
import { Button, Card, inPlace, Problem, useColors, useInFront, useWork, Waiting, Words } from '../src/ui.tsx';

// How long the emergency contact need not be looked at once that was put off. A phone keeps an app open for days, so waiting
// until it is opened anew could mean never.
const putOff = 8 * 60 * 60_000;

// The conversations, new ones first. What was said in them is not shown here.
export default function Conversations() {
  const router = useRouter();
  const colors = useColors();
  const { fontScale } = useWindowDimensions();
  const { account, last, staff } = useApp();
  const { busy, error, run } = useWork();
  const seen = useRef<Marks>(undefined);
  // Until when it was put off. The page is drawn anew each time the app comes to the front, and looks at the clock then.
  const [later, setLater] = useState(0);
  const load = useCallback(() => void run(reloadAccount), [run]);
  useInFront(
    useCallback(() => {
      let stop: (() => void) | undefined;
      const watch = () => {
        stop?.();
        load();
        stop = follow(client, '/events', {
          news(news) {
            if (news.type !== 'account') return;
            const before = seen.current;
            seen.current = news.marks;
            if (before && JSON.stringify(before) !== JSON.stringify(news.marks)) load();
          },
          online() {},
          failed() {}
        });
      };
      if (AppState.currentState !== 'background') watch();
      const listener = AppState.addEventListener('change', state => {
        if (state === 'active') watch();
        else if (state === 'background') stop?.();
      });
      return () => {
        listener.remove();
        stop?.();
      };
    }, [load])
  );
  // After a login that had ended by itself, back to where the user was.
  const back = useRef(last);
  useEffect(() => {
    if (!account || !back.current) return;
    const id = back.current;
    back.current = undefined;
    if (account.conversations.some(conversation => conversation.id === id)) router.push(`/chat/${id}`);
  }, [account, router]);
  if (account?.onboarding === 'pending') return <Redirect href="/welcome" />;

  const start = () =>
    void run(async () => {
      const { id } = await client.call<{ id: string }>('POST', '/conversations');
      router.push(`/chat/${id}`);
    });
  const remove = ({ id, created_at }: ConversationRecord) =>
    Alert.alert(own.remove, ui('removeConfirm', { time: when(created_at) }), [
      { text: devices.cancel, style: 'cancel' },
      {
        text: own.remove,
        style: 'destructive',
        onPress: () =>
          void run(async () => {
            await client.call('DELETE', `/conversations/${id}`);
            await drafts.write(id);
            if (last === id) visited(undefined);
            await reloadAccount();
          })
      }
    ]);
  const origin = ({ client, name }: ConversationRecord) => name ?? (client ? devices.clients[client] : undefined);
  return (
    <>
      <Stack.Screen
        options={{
          title: account?.agent?.name ?? 'Momo',
          headerRight: () => (
            <Pressable
              accessibilityRole="button"
              hitSlop={12}
              style={styles.header}
              onPress={() => {
                // They went somewhere else. An answer that comes late does not take them away from there.
                back.current = undefined;
                router.push('/settings');
              }}
            >
              <Words {...inPlace} style={{ color: colors.accent }}>
                {own.settings}
              </Words>
            </Pressable>
          )
        }}
      />
      <FlatList
        data={account?.conversations ?? []}
        keyExtractor={({ id }) => id}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.list}
        refreshing={false}
        onRefresh={load}
        ListHeaderComponent={
          <View style={styles.top}>
            <Words kind="note">{noticeFor(staff)}</Words>
            {account?.agreed === false && (
              // Nothing new is sent before this. What is already there can still be read, exported and deleted.
              <Card>
                <Words kind="heading">{access.agree.title}</Words>
                <Words>{access.agree.intro}</Words>
                {agreement.lines.map(line => (
                  <Words key={line}>{line}</Words>
                ))}
                <Words kind="note">{agreement.agree}</Words>
                <Button
                  label={access.agree.submit}
                  busy={busy}
                  onPress={() =>
                    void run(async () => {
                      await client.call('POST', '/notice', { version: signupNoticeVersion });
                      await reloadAccount();
                    })
                  }
                />
              </Card>
            )}
            {account?.contact === 'check' && Date.now() >= later && (
              // A backup came back, so the emergency contact may be an old one (MOMO-US-404).
              <Card>
                <Words>{contact.reminder.text}</Words>
                <Button label={contact.reminder.open} onPress={() => router.push('/settings/contact')} />
                <Button kind="plain" label={contact.reminder.later} onPress={() => setLater(Date.now() + putOff)} />
              </Card>
            )}
            <Button
              label={ui('newConversation')}
              busy={busy && !!account}
              disabled={!account || account.agreed === false}
              onPress={start}
            />
            <Problem error={error} retry={load} />
            {!account && !error && <Waiting />}
          </View>
        }
        renderItem={({ item }) => (
          <View
            style={[
              styles.row,
              fontScale > 1.5 && styles.stacked,
              { backgroundColor: colors.surface, borderColor: colors.line }
            ]}
          >
            <Pressable accessibilityRole="button" style={styles.open} onPress={() => router.push(`/chat/${item.id}`)}>
              <Words>{when(item.created_at)}</Words>
              {origin(item) && <Words kind="note">{own.from(origin(item)!)}</Words>}
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${ui('removeConversation')} · ${when(item.created_at)}`}
              hitSlop={8}
              style={styles.remove}
              onPress={() => remove(item)}
            >
              <Words kind="note" style={{ color: colors.danger }}>
                {own.remove}
              </Words>
            </Pressable>
          </View>
        )}
      />
    </>
  );
}
const styles = StyleSheet.create({
  header: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  list: { padding: 16, gap: 10 },
  top: { gap: 14, marginBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 14 },
  // With large letters “Delete” beside it leaves too little room for a word.
  stacked: { flexDirection: 'column', alignItems: 'stretch' },
  open: { flexGrow: 1, flexShrink: 1, padding: 14, gap: 2, minHeight: 48 },
  remove: { padding: 14, minHeight: 48, justifyContent: 'center' }
});
