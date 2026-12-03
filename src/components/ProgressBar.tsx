import { View } from 'react-native';
import { colors } from './theme';

/** Fill shows spent / available; turns red once over. */
export function ProgressBar({ spent, available, color = colors.primary }: { spent: number; available: number; color?: string }) {
  const over = spent > available;
  const fraction = available <= 0 ? (spent > 0 ? 1 : 0) : Math.min(spent / available, 1);
  return (
    <View style={{ height: 10, borderRadius: 5, backgroundColor: colors.track, overflow: 'hidden' }}>
      <View style={{ width: `${fraction * 100}%`, height: '100%', borderRadius: 5, backgroundColor: over ? colors.danger : color }} />
    </View>
  );
}
