import { Pressable, Text, View } from 'react-native';
import { colors } from './theme';

export type Chip = { id: string; name: string; color?: string };

export function CategoryChips({ items, selected, onSelect }: {
  items: Chip[]; selected: string | undefined; onSelect: (id: string) => void;
}) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {items.map((c) => {
        const on = c.id === selected;
        return (
          <Pressable
            key={c.id}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => onSelect(c.id)}
            style={{
              paddingVertical: 10, paddingHorizontal: 16, borderRadius: 999, borderWidth: 2,
              borderColor: c.color ?? colors.primary, backgroundColor: on ? (c.color ?? colors.primary) : colors.card,
            }}>
            <Text style={{ fontSize: 16, fontWeight: '600', color: on ? '#fff' : colors.text }}>{c.name}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
