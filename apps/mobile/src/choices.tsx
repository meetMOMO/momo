import { Pressable, StyleSheet, View } from 'react-native';
import { useColors, Words } from './ui.tsx';

// One of a few.
export function Choices<T extends string>({
  label,
  options,
  value,
  onChange,
  disabled
}: {
  label: string;
  options: readonly (readonly [value: T, label: string])[];
  value: T | undefined;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  const colors = useColors();
  return (
    <View style={styles.group} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Words kind="note">{label}</Words>
      <View style={styles.options}>
        {options.map(([option, name]) => (
          <Pressable
            key={option}
            accessibilityRole="radio"
            accessibilityState={{ checked: option === value, disabled }}
            disabled={disabled}
            onPress={() => onChange(option)}
            style={[
              styles.option,
              { borderColor: option === value ? colors.accent : colors.line, borderWidth: option === value ? 2 : 1 }
            ]}
          >
            <Words kind="note" style={{ color: colors.ink }}>
              {name}
            </Words>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  group: { gap: 6 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  option: { borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11, minHeight: 44 }
});
