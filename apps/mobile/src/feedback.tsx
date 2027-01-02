import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { feedbackCategories, type Reply, type ReplyFeedback, type ReplyFeedbackRequest } from '@meetmomo/momo-contract';
import { feedbackCopy } from '@meetmomo/momo-wording';
import { client } from './app.ts';
import { Failure } from './client.ts';
import { fill, language, own } from './text.ts';
import { Button, Problem, Toggle, useColors, useWork, Words } from './ui.tsx';

const text = feedbackCopy[language];

// What was wrong with a reply, or an appeal against a safety notice (MOMO-US-012). A note is written on the web page. Here it
// is shown, and the consent to use it can be taken back. `changed`: the list lets go of a line that is far away, so what was
// chosen is kept with the reply and not here. `read` asks the server for it and keeps it there too.
export function Feedback({
  reply,
  changed,
  read
}: {
  reply: Reply;
  changed: (feedback?: ReplyFeedback) => void;
  read: () => Promise<ReplyFeedback | undefined>;
}) {
  const colors = useColors();
  const [open, setOpen] = useState(false);
  const saved = reply.feedback;
  const { busy, error, run } = useWork();
  // An appeal against a stop goes through the complaints page, where somebody decides about it.
  if (reply.kind === 'minor') return null;
  const appeal = reply.kind !== 'normal';
  const path = `/replies/${reply.reply_id}/feedback`;
  const send = async (feedback: ReplyFeedbackRequest) =>
    changed(await client.call<ReplyFeedback>('PUT', path, feedback));
  // The server takes a note that does not go along for one that was deleted, and the consent with it. What goes along is what
  // it has now, not what this page read long ago: the note may have been written or taken back on the web page since.
  const choose = (category: ReplyFeedback['category']) =>
    void run(async () => {
      const now = await read();
      await send({ category, ...(now?.note && { note: now.note, improve: now.improve }) });
    });
  // They agree to the words they see. Should others be there now, those are shown and nothing is agreed to.
  const agree = (improve: boolean) =>
    void run(async () => {
      const now = await read();
      if (now?.note && (!improve || now.note === saved?.note))
        return send({ category: now.category, note: now.note, improve });
      if (improve) throw new Failure('changed', false);
    });
  const withdraw = () =>
    void run(async () => {
      await client.call('DELETE', path);
      changed();
    });
  return (
    <View style={styles.box}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        hitSlop={10}
        onPress={() => {
          setOpen(!open);
          // Without an answer, what was read before stays. It is asked again before anything is sent.
          if (!open) void read().catch(() => {});
        }}
      >
        <Words kind="note" style={{ color: colors.accent }}>
          {open ? text.close : text.open}
        </Words>
      </Pressable>
      {open && (
        <>
          <Words kind="note">{appeal ? text.appeal.group : text.group}</Words>
          <View style={styles.choices}>
            {(appeal ? (['inappropriate'] as const) : feedbackCategories).map(category => (
              <Pressable
                key={category}
                accessibilityRole="radio"
                accessibilityState={{ checked: saved?.category === category, disabled: busy }}
                disabled={busy}
                onPress={() => choose(category)}
                style={[styles.choice, { borderColor: saved?.category === category ? colors.accent : colors.line }]}
              >
                <Words kind="note">{appeal ? text.appeal.option : text.categories[category]}</Words>
              </Pressable>
            ))}
          </View>
          {appeal && !saved && <Words kind="note">{text.appeal.hint}</Words>}
          {saved && (
            <>
              <Words kind="note" accessibilityLiveRegion="polite">
                {appeal
                  ? fill(text.appeal.saved, { id: saved.id.slice(0, 8).toUpperCase() })
                  : fill(text.saved, { category: text.categories[saved.category] })}
              </Words>
              {saved.note && (
                <>
                  <Words kind="note">{own.feedbackNote}</Words>
                  <Words>{saved.note}</Words>
                  <Toggle
                    label={text.improve}
                    hint={text.improveHint}
                    value={saved.improve}
                    disabled={busy}
                    onChange={agree}
                  />
                </>
              )}
              <Button
                kind="plain"
                label={appeal ? text.appeal.withdraw : text.withdraw}
                busy={busy}
                onPress={withdraw}
              />
            </>
          )}
          <Problem error={error} />
        </>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  box: { gap: 8, marginTop: 4 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, minHeight: 44 }
});
