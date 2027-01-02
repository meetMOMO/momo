import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentRef } from 'react';
import {
  AccessibilityInfo,
  AppState,
  FlatList,
  KeyboardAvoidingView,
  Linking,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollView
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  stopAppeals,
  waitsForAnswer,
  type Channels,
  type MemoryStatus,
  type OnboardingHintResult,
  type PendingTurn,
  type Reply,
  type ReplyFeedback
} from '@meetmomo/momo-contract';
import { phoneParts } from '@meetmomo/momo-wording';
import { active, client, dial, drafts, reloadAccount, useApp, visited } from '../../src/app.ts';
import { openConversation } from '../../src/conversation.ts';
import type { Marks } from '../../src/events.ts';
import { Feedback } from '../../src/feedback.tsx';
import { failed, memory, noticeFor, onboarding, own, pending as review, protection, ui } from '../../src/text.ts';
import { Button, Page, useColors, useInFront, useLoaded, Waiting, Words, inPlace } from '../../src/ui.tsx';

type Item = { key: string; reply?: Reply; pending?: PendingTurn; unsaved?: boolean };

export default function Chat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { account, staff } = useApp();
  const colors = useColors();
  const header = useHeaderHeight();
  const below = Math.max(useSafeAreaInsets().bottom, 10);
  const channels = useLoaded<Channels>('/channels');
  // How many memories wait to be confirmed, and never what they say (MOMO-US-113). Asked when the page comes to the front,
  // after a reply, and when a switch was changed or something deleted elsewhere, never on a timer. Without an answer
  // nothing is shown.
  const [waiting, setWaiting] = useState(0);
  const round = useRef(0);
  const askWaiting = useCallback(() => {
    const mine = ++round.current;
    void client
      .call<MemoryStatus>('GET', '/memory')
      .then(({ enabled, candidates }) => (enabled ? candidates.filter(waitsForAnswer).length : 0))
      .catch(() => 0)
      // An older answer may come after a newer one.
      .then(count => mine === round.current && setWaiting(count));
  }, []);

  const seen = useRef<Marks>(undefined);
  const conversation = useMemo(
    () =>
      openConversation(client, id, drafts, marks => {
        const before = seen.current;
        seen.current = marks;
        if (before && (before.settings !== marks.settings || before.conversations !== marks.conversations))
          void reloadAccount().catch(() => {});
        if (before && (before.settings !== marks.settings || before.data !== marks.data)) askWaiting();
      }),
    [id, askWaiting]
  );
  const view = useSyncExternalStore(conversation.subscribe, conversation.get);
  const [hint, setHint] = useState(false);
  useEffect(() => {
    visited(id);
    if (AppState.currentState !== 'background') conversation.enter();
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') conversation.enter();
      else if (state === 'background') conversation.leave();
    });
    return () => {
      listener.remove();
      conversation.leave();
    };
  }, [conversation, id]);

  useInFront(
    useCallback(() => {
      askWaiting();
      const listener = AppState.addEventListener('change', state => state === 'active' && askWaiting());
      return () => listener.remove();
    }, [askWaiting])
  );

  // A reply that comes while the page is open is read out by the screen reader. The ones from before are not.
  const { replies, arrived, pending, dataVersion, online } = view;
  useEffect(() => {
    for (const { reply } of arrived) AccessibilityInfo.announceForAccessibility(reply);
    if (arrived.length) askWaiting();
  }, [arrived, askWaiting]);

  // Opened without a network, the call button is still missing. Asked again when the conversation is back and with each
  // reply. Not whenever it failed: a server that goes on failing would be asked without a pause.
  useEffect(() => {
    if (online && dataVersion !== undefined && channels.error && !channels.data) void channels.reload();
  }, [online, dataVersion, replies.length]);

  // Stays at the newest message unless the user scrolled up. Only the user's own hand counts: when a long reply comes, the
  // list grows before it moves, which looks the same as having scrolled up.
  const list = useRef<FlatList<Item>>(null);
  const atEnd = useRef(true);
  const held = useRef(false);
  const look = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = nativeEvent;
    if (held.current) atEnd.current = contentSize.height - contentOffset.y - layoutMeasurement.height < 80;
  };
  const follow = useCallback(() => {
    // To where the content really ends. The list itself only estimates that, and leaves out the space around.
    const scroll = list.current?.getNativeScrollRef() as ComponentRef<typeof ScrollView> | null | undefined;
    if (atEnd.current) scroll?.scrollToEnd({ animated: false });
  }, []);

  async function send() {
    void active();
    atEnd.current = true;
    held.current = false;
    const message = await conversation.send();
    // Skipped the first-run explanation and now said something worth keeping: mentioned once, by the server's choice.
    if (!message || account?.onboarding !== 'skipped') return;
    const { show } = await client
      .call<OnboardingHintResult>('POST', '/onboarding/hint', { client_message_id: message })
      .catch(() => ({ show: false }));
    if (!show) return;
    setHint(true);
    void reloadAccount().catch(() => {});
  }

  if (view.removed)
    return (
      <Page>
        <Words>{own.removed}</Words>
        <Button label={ui('conversations')} onPress={() => router.dismissTo('/')} />
      </Page>
    );
  const firstUnsaved = replies.find(({ unsaved }) => unsaved)?.reply_id;
  const items: Item[] = [
    ...replies.map(reply => ({ key: reply.reply_id, reply, unsaved: reply.reply_id === firstUnsaved })),
    ...pending.map(turn => ({ key: turn.client_message_id, pending: turn }))
  ];
  const name = account?.agent?.name ?? 'Momo';
  return (
    <KeyboardAvoidingView
      style={[styles.fill, { backgroundColor: colors.page }]}
      behavior="padding"
      // The room below the composer is for the bar at the bottom of the screen, which the keyboard covers.
      keyboardVerticalOffset={header - below + 10}
    >
      <Stack.Screen
        options={{
          title: name,
          headerRight: () =>
            channels.data?.available.input ? (
              <Pressable
                accessibilityRole="button"
                hitSlop={12}
                style={styles.header}
                onPress={() => {
                  dial(id);
                  router.push(`/call/${id}`);
                }}
              >
                <Words {...inPlace} style={{ color: colors.accent }}>
                  {own.call.start}
                </Words>
              </Pressable>
            ) : null
        }}
      />
      <View style={[styles.notice, { borderColor: colors.line, backgroundColor: colors.surface }]}>
        <Words {...inPlace} kind="note">
          {noticeFor(staff)}
        </Words>
        {!online && (
          <Words {...inPlace} kind="note" accessibilityLiveRegion="polite">
            {own.reconnecting}
          </Words>
        )}
        {waiting > 0 && (
          <Pressable
            accessibilityRole="button"
            style={styles.waiting}
            onPress={() => router.push({ pathname: '/settings/memory', params: { waiting: 'first' } })}
          >
            <Words {...inPlace} kind="note" style={{ color: colors.accent }}>
              {review.summary(waiting)}
            </Words>
          </Pressable>
        )}
      </View>
      <FlatList
        ref={list}
        style={styles.fill}
        contentContainerStyle={styles.list}
        data={items}
        keyExtractor={({ key }) => key}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        onContentSizeChange={follow}
        onLayout={follow}
        scrollEventThrottle={100}
        onScrollBeginDrag={() => {
          held.current = true;
        }}
        onScroll={look}
        onMomentumScrollEnd={event => {
          look(event);
          held.current = false;
        }}
        ListEmptyComponent={
          dataVersion === undefined && !view.problem ? <Waiting /> : <Words kind="note">{ui('emptyTitle')}</Words>
        }
        renderItem={({ item }) =>
          item.reply ? (
            <Exchange
              reply={item.reply}
              unsaved={!!item.unsaved}
              name={name}
              rate={feedback => conversation.rate(item.reply!.reply_id, feedback)}
              rated={() => conversation.rated(item.reply!.reply_id)}
            />
          ) : (
            <Unanswered
              turn={item.pending!}
              cancel={() => void conversation.cancel(item.pending!.client_message_id)}
              resume={() => void conversation.resume(item.pending!.client_message_id)}
            />
          )
        }
      />
      <View
        style={[styles.composer, { borderColor: colors.line, backgroundColor: colors.surface, paddingBottom: below }]}
      >
        {account?.stopped && (
          <View style={styles.block}>
            <Words {...inPlace} kind="note" accessibilityLiveRegion="polite">
              {protection.stopped[account.stopped] ?? protection.stopped.paused}
            </Words>
            {stopAppeals[account.stopped] && (
              <Button
                {...inPlace}
                kind="plain"
                label={protection.stopped.appeal}
                onPress={() => router.push('/settings/help')}
              />
            )}
          </View>
        )}
        {hint && (
          <View style={styles.block}>
            <Words {...inPlace} kind="note">
              {onboarding.hint.text}
            </Words>
            <Button
              {...inPlace}
              kind="plain"
              label={onboarding.hint.open}
              onPress={() => router.push('/settings/memory')}
            />
            <Button {...inPlace} kind="plain" label={onboarding.hint.dismiss} onPress={() => setHint(false)} />
          </View>
        )}
        {view.problem && (
          <Words {...inPlace} kind="danger">
            {failed(view.problem)}
            {view.draft.retry ? ` ${own.unsent}` : ''}
          </Words>
        )}
        <View style={styles.line}>
          <TextInput
            {...inPlace}
            accessibilityLabel={ui('message')}
            placeholder={ui('localPlaceholder', { name })}
            placeholderTextColor={colors.muted}
            value={view.draft.text}
            onChangeText={conversation.type}
            multiline
            maxLength={2000}
            style={[styles.input, { color: colors.ink, borderColor: colors.line, backgroundColor: colors.page }]}
          />
          <Button
            {...inPlace}
            {...inPlace}
            label={view.sending ? ui('sending') : ui('send')}
            busy={view.sending}
            disabled={!view.draft.text.trim() || dataVersion === undefined}
            onPress={() => void send()}
          />
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const Mine = ({ text }: { text: string }) => {
  const colors = useColors();
  return (
    <View style={[styles.bubble, styles.mine, { backgroundColor: colors.primary }]}>
      <Words selectable style={{ color: colors.onPrimary }}>
        {text}
      </Words>
    </View>
  );
};
function Exchange({
  reply,
  unsaved,
  name,
  rate,
  rated
}: {
  reply: Reply;
  unsaved: boolean;
  name: string;
  rate: (feedback?: ReplyFeedback) => void;
  rated: () => Promise<ReplyFeedback | undefined>;
}) {
  const colors = useColors();
  const router = useRouter();
  const normal = reply.kind === 'normal';
  return (
    <View style={styles.block}>
      {/* What Momo had asked first, before the answer to it (MOMO-US-308). */}
      {reply.asked && <Words selectable>{reply.asked}</Words>}
      <Mine text={reply.input} />
      <View
        accessibilityLabel={`${name}：${reply.reply}`}
        style={[
          styles.bubble,
          { backgroundColor: colors.surface, borderWidth: 1, borderColor: normal ? colors.line : colors.accent }
        ]}
      >
        <Words selectable>
          {normal
            ? reply.reply
            : // A notice may name a number to call. The system asks before it dials.
              phoneParts(reply.reply).map(({ text, phone }, index) =>
                phone ? (
                  <Words
                    key={index}
                    accessibilityRole="link"
                    style={{ color: colors.accent, textDecorationLine: 'underline' }}
                    onPress={() => void Linking.openURL(`tel:${phone}`).catch(() => {})}
                  >
                    {text}
                  </Words>
                ) : (
                  text
                )
              )}
        </Words>
      </View>
      {!!reply.noted?.length && (
        <Button
          kind="plain"
          label={memory.notes.open}
          onPress={() => router.push({ pathname: '/settings/memory', params: { note: reply.noted![0] } })}
        />
      )}
      {unsaved && <Words kind="note">{ui('unsavedNotice')}</Words>}
      <Feedback reply={reply} changed={rate} read={rated} />
    </View>
  );
}
function Unanswered({ turn, cancel, resume }: { turn: PendingTurn; cancel: () => void; resume: () => void }) {
  const working = turn.state === 'queued' || turn.state === 'processing';
  return (
    <View style={styles.block}>
      {turn.asked && <Words selectable>{turn.asked}</Words>}
      <Mine text={turn.input} />
      <Words kind="note" accessibilityLiveRegion="polite">
        {ui(working ? 'processing' : 'paused')}
      </Words>
      <View style={styles.line}>
        {!working && <Button kind="plain" label={ui('retryGenerate')} onPress={resume} />}
        <Button kind="plain" label={ui('stop')} onPress={cancel} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  notice: { paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: 1 },
  waiting: { minHeight: 44, justifyContent: 'center' },
  list: { padding: 16, gap: 18 },
  block: { gap: 8 },
  bubble: { borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10, maxWidth: '88%', alignSelf: 'flex-start' },
  mine: { alignSelf: 'flex-end' },
  composer: { borderTopWidth: 1, paddingHorizontal: 12, paddingTop: 10, gap: 8 },
  line: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, flexWrap: 'wrap' },
  input: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 180,
    fontSize: 16,
    minHeight: 48,
    maxHeight: 160,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12
  }
});
