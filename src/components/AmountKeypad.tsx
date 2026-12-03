import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, radius } from './theme';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫'];

/** Applies one key press to the typed amount: digits, one decimal point, at most 2 decimals. */
export function pressKey(value: string, key: string): string {
  if (key === '⌫') return value.slice(0, -1);
  if (key === '.') return value.includes('.') ? value : (value || '0') + '.';
  const [, decimals] = value.split('.');
  if (decimals !== undefined && decimals.length >= 2) return value;
  if (value === '0') return key;
  if (value.replace('.', '').length >= 8) return value;
  return value + key;
}

export function AmountKeypad({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <View style={styles.grid}>
      {KEYS.map((k) => (
        <Pressable
          key={k}
          accessibilityRole="button"
          accessibilityLabel={`Key ${k}`}
          onPress={() => onChange(pressKey(value, k))}
          style={({ pressed }) => [styles.key, pressed && { backgroundColor: colors.track }]}>
          <Text style={styles.keyText}>{k}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 8 },
  key: { width: '32%', paddingVertical: 14, alignItems: 'center', backgroundColor: colors.card, borderRadius: radius, borderWidth: 1, borderColor: colors.border },
  keyText: { fontSize: 24, color: colors.text },
});
