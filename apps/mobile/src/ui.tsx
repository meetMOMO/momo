import { useIsFocused } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  useColorScheme,
  View,
  type TextInputProps,
  type TextProps
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { client } from './app.ts';
import { Failure, told } from './client.ts';
import { failed, own } from './text.ts';

// The few pieces every screen is made of (MOMO-US-611). Text follows the system's size and nothing has a fixed height,
// so that large letters are never cut off.
const light = {
  page: '#f6f8fc',
  surface: '#ffffff',
  ink: '#172541',
  muted: '#5b6880',
  line: '#d9e0ec',
  primary: '#2563eb',
  onPrimary: '#ffffff',
  accent: '#1d4ed8',
  danger: '#b42a26'
};
const dark: typeof light = {
  page: '#101725',
  surface: '#172236',
  ink: '#eef5ff',
  muted: '#adbcd4',
  line: '#2b3951',
  primary: '#2563eb',
  onPrimary: '#ffffff',
  accent: '#92b6ff',
  danger: '#ff958c'
};
export const useColors = () => (useColorScheme() === 'dark' ? dark : light);

// What stays in place while the rest of the page scrolls. At the largest sizes of the system it would leave no room for
// what it belongs to, so it grows up to here. Everything that scrolls has no limit.
export const inPlace = { maxFontSizeMultiplier: 1.5 };
type Kind = 'body' | 'title' | 'heading' | 'note' | 'danger';
export function Words({ kind = 'body', style, ...rest }: TextProps & { kind?: Kind }) {
  const colors = useColors();
  const color = kind === 'note' ? colors.muted : kind === 'danger' ? colors.danger : colors.ink;
  return (
    <Text
      accessibilityRole={kind === 'title' || kind === 'heading' ? 'header' : undefined}
      // Read out as soon as it appears.
      accessibilityLiveRegion={kind === 'danger' ? 'assertive' : undefined}
      role={kind === 'danger' ? 'alert' : undefined}
      style={[styles[kind], { color }, style]}
      {...rest}
    />
  );
}
export function Button({
  label,
  onPress,
  kind = 'primary',
  disabled,
  busy,
  maxFontSizeMultiplier
}: {
  label: string;
  onPress: () => void;
  kind?: 'primary' | 'plain' | 'danger';
  disabled?: boolean;
  busy?: boolean;
  maxFontSizeMultiplier?: number;
}) {
  const colors = useColors();
  const filled = kind === 'primary';
  const color = filled ? colors.onPrimary : kind === 'danger' ? colors.danger : colors.accent;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!(disabled || busy), busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        filled ? { backgroundColor: colors.primary } : { borderColor: colors.line, borderWidth: 1 },
        { opacity: disabled || busy ? 0.5 : pressed ? 0.8 : 1 }
      ]}
    >
      <Text maxFontSizeMultiplier={maxFontSizeMultiplier} style={[styles.buttonText, { color }]}>
        {label}
      </Text>
    </Pressable>
  );
}
export type Typed = ComponentRef<typeof TextInput>;
export function Field({ label, ...rest }: TextInputProps & { label: string; ref?: Ref<Typed> }) {
  const colors = useColors();
  return (
    <View style={styles.field}>
      <Words kind="note">{label}</Words>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        style={[styles.input, { color: colors.ink, backgroundColor: colors.surface, borderColor: colors.line }]}
        {...rest}
      />
    </View>
  );
}
export function Toggle({
  label,
  hint,
  value,
  onChange,
  disabled
}: {
  label: string;
  hint?: string;
  value: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <View style={styles.toggle}>
      <View style={styles.grow}>
        <Words>{label}</Words>
        {hint && <Words kind="note">{hint}</Words>}
      </View>
      <Switch
        accessibilityLabel={label}
        accessibilityHint={hint}
        // React Native puts it at the top of the row unless told.
        style={styles.middle}
        value={value}
        disabled={disabled}
        onValueChange={onChange}
      />
    </View>
  );
}
// A number that goes up and down in steps, for what others show as a slider. A screen reader changes it with a swipe.
export function Stepper({
  label,
  value,
  min,
  max,
  step,
  unit = '',
  onChange,
  disabled
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  onChange: (value: number) => void;
  disabled?: boolean;
}) {
  const colors = useColors();
  const text = `${value}${unit}`;
  const change = (by: number) => {
    const next = Math.min(max, Math.max(min, value + by));
    if (!disabled && next !== value) onChange(next);
  };
  const button = (sign: string, by: number) => {
    const rests = disabled || value === (by < 0 ? min : max);
    return (
      <Pressable
        importantForAccessibility="no"
        disabled={rests}
        onPress={() => change(by)}
        style={({ pressed }) => [styles.step, { borderColor: colors.line, opacity: rests ? 0.5 : pressed ? 0.8 : 1 }]}
      >
        <Text style={[styles.buttonText, { color: colors.accent }]}>{sign}</Text>
      </Pressable>
    );
  };
  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ min, max, now: value, text }}
      accessibilityState={{ disabled }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={({ nativeEvent }) => change(nativeEvent.actionName === 'increment' ? step : -step)}
      style={styles.toggle}
    >
      <View style={styles.grow}>
        <Words>{label}</Words>
      </View>
      {button('−', -step)}
      <Words>{text}</Words>
      {button('+', step)}
    </View>
  );
}
export function Card({ children }: { children: ReactNode }) {
  const colors = useColors();
  return <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>{children}</View>;
}
// Over the page, whichever it is, until it is put away.
export const Standing = ({ children }: { children: ReactNode }) => (
  <View style={{ position: 'absolute', left: 16, right: 16, bottom: 110 }} accessibilityLiveRegion="polite">
    <Card>{children}</Card>
  </View>
);
// A page without a title bar is `bare` and keeps clear of the status bar itself. Left to the system, the page would stay
// moved up under it once the keyboard has been open.
// A page without a title bar ends below the clock of the phone. Otherwise its text scrolls through it.
export function BelowClock({ children }: { children: ReactNode }) {
  const colors = useColors();
  const { top } = useSafeAreaInsets();
  return <View style={{ flex: 1, paddingTop: top, backgroundColor: colors.page }}>{children}</View>;
}
export function Page({ children, bare }: { children: ReactNode; bare?: boolean }) {
  const colors = useColors();
  const { bottom, left, right } = useSafeAreaInsets();
  const page = (
    <ScrollView
      style={{ backgroundColor: colors.page }}
      contentInsetAdjustmentBehavior={bare ? 'never' : 'automatic'}
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[
        styles.page,
        { paddingBottom: 24 + bottom, paddingLeft: 16 + left, paddingRight: 16 + right }
      ]}
    >
      {children}
    </ScrollView>
  );
  return bare ? <BelowClock>{page}</BelowClock> : page;
}
export const Problem = ({ error, retry }: { error?: Failure; retry?: () => void }) =>
  error ? (
    <View style={styles.field}>
      <Words kind="danger">{failed(error)}</Words>
      {retry && <Button kind="plain" label={own.retry} onPress={retry} />}
    </View>
  ) : null;
export const Waiting = () => <ActivityIndicator style={styles.waiting} />;

// One thing at a time on a page: while it runs the buttons rest, and what went wrong is said.
export function useWork() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Failure>();
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    return () => void (shown.current = false);
  }, []);
  const run = useCallback(async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try {
      await work();
      return true;
    } catch (error) {
      if (shown.current) setError(told(error));
      // A fault of this app's own is said too, and still reaches the developer.
      if (!(error instanceof Failure)) throw error;
      return false;
    } finally {
      if (shown.current) setBusy(false);
    }
  }, []);
  return { busy, error, run };
}
// What a page does while it is the one in front. `effect` has to stay the same between renders. The router's own
// useFocusEffect waits for an event that never comes to the first page after a login, which then loads forever.
export function useInFront(effect: () => void | (() => void)) {
  const inFront = useIsFocused();
  useEffect(() => (inFront ? effect() : undefined), [inFront, effect]);
}
// What a page shows, read when it opens and again on request. Nothing of it is kept.
export function useLoaded<T>(path: string) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<Failure>();
  const reload = useCallback(
    () =>
      client.call<T>('GET', path).then(
        next => {
          setData(next);
          setError(undefined);
        },
        (reason: unknown) => {
          setError(told(reason));
          if (!(reason instanceof Failure)) throw reason;
        }
      ),
    [path]
  );
  useEffect(() => void reload(), [reload]);
  return { data, error, reload };
}

const styles = StyleSheet.create({
  body: { fontSize: 16, lineHeight: 24 },
  title: { fontSize: 26, lineHeight: 34, fontWeight: '700' },
  heading: { fontSize: 18, lineHeight: 26, fontWeight: '600' },
  note: { fontSize: 14, lineHeight: 21 },
  danger: { fontSize: 15, lineHeight: 22 },
  button: {
    minHeight: 48,
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center'
  },
  buttonText: { fontSize: 16, lineHeight: 22, fontWeight: '600', textAlign: 'center' },
  field: { gap: 6 },
  input: { fontSize: 16, minHeight: 48, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10 },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 48 },
  grow: { flex: 1, gap: 2 },
  step: {
    minWidth: 48,
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center'
  },
  middle: { alignSelf: 'center' },
  card: { borderWidth: 1, borderRadius: 16, padding: 16, gap: 12 },
  page: { padding: 16, gap: 16 },
  waiting: { padding: 24 }
});
