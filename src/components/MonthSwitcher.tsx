import { Pressable, Text, View } from 'react-native';
import { addMonths, monthLabel } from '../lib/dates';
import { colors } from './theme';

export function MonthSwitcher({ month, onChange }: { month: string; onChange: (m: string) => void }) {
  const arrow = (label: string, glyph: string, n: number) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={12} onPress={() => onChange(addMonths(month, n))}>
      <Text style={{ fontSize: 26, color: colors.primary, paddingHorizontal: 8 }}>{glyph}</Text>
    </Pressable>
  );
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
      {arrow('Previous month', '‹', -1)}
      <Text style={{ fontSize: 18, fontWeight: '600', color: colors.text, minWidth: 150, textAlign: 'center' }}>{monthLabel(month)}</Text>
      {arrow('Next month', '›', 1)}
    </View>
  );
}
