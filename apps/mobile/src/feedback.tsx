import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { feedbackCategories, type Reply, type ReplyFeedback } from '@meetmomo/momo-contract';
import { feedbackCopy } from '@meetmomo/momo-wording';
import { client } from './app.ts';
import { fill, language } from './text.ts';
import { Button, Problem, useColors, useWork, Words } from './ui.tsx';

const text = feedbackCopy[language];

// What was wrong with a reply, or an appeal against a safety notice (MOMO-US-012). Notes are left to the page.
export function Feedback({ reply }: { reply: Reply }) {
  const colors = useColors();
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<ReplyFeedback | undefined>(reply.feedback);
  const { busy, error, run } = useWork();
  // An appeal against a stop goes through the complaints page, where somebody decides about it.
  if (reply.kind === 'fault' || reply.kind === 'minor') return null;
  const appeal = reply.kind !== 'normal';
  const path = `/replies/${reply.reply_id}/feedback`;
  const choose = (category: ReplyFeedback['category']) =>
    void run(async () => setSaved(await client.call<ReplyFeedback>('PUT', path, { category })));
  const withdraw = () =>
    void run(async () => {
      await client.call('DELETE', path);
      setSaved(undefined);
    });
  return (
    <View style={styles.box}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        hitSlop={10}
        onPress={() => setOpen(!open)}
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
                  ? fill(text.appeal.saved, { id: saved.id.slice(0, 8) })
                  : fill(text.saved, { category: text.categories[saved.category] })}
              </Words>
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
