import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { colors, radius, space } from './theme';

export function Screen({ children, scroll = true }: { children: ReactNode; scroll?: boolean }) {
  const body = <View style={styles.screen}>{children}</View>;
  return scroll ? <ScrollView style={styles.bg} keyboardShouldPersistTaps="handled">{body}</ScrollView> : <View style={[styles.bg, { flex: 1 }]}>{body}</View>;
}

export function Title({ children }: { children: ReactNode }) {
  return <Text style={styles.title}>{children}</Text>;
}

export function Muted({ children }: { children: ReactNode }) {
  return <Text style={styles.muted}>{children}</Text>;
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ gap: space(1) }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput accessibilityLabel={label} placeholderTextColor={colors.muted} style={styles.input} {...props} />
    </View>
  );
}

export function Button({ title, onPress, disabled, loading, kind = 'primary' }: {
  title: string; onPress: () => void; disabled?: boolean; loading?: boolean; kind?: 'primary' | 'secondary' | 'danger';
}) {
  const off = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [styles.button, styles[kind], off && { opacity: 0.5 }, pressed && { opacity: 0.8 }]}>
      {loading ? <ActivityIndicator color={kind === 'primary' ? colors.primaryText : colors.text} /> :
        <Text style={[styles.buttonText, kind !== 'primary' && { color: kind === 'danger' ? colors.danger : colors.text }]}>{title}</Text>}
    </Pressable>
  );
}

export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  return <Text accessibilityRole="alert" style={styles.error}>{(error as Error).message ?? String(error)}</Text>;
}

export function Card({ children }: { children: ReactNode }) {
  return <View style={styles.card}>{children}</View>;
}

const styles = StyleSheet.create({
  bg: { backgroundColor: colors.bg },
  screen: { padding: space(5), gap: space(4) },
  title: { fontSize: 26, fontWeight: '700', color: colors.text },
  muted: { fontSize: 15, color: colors.muted },
  label: { fontSize: 14, fontWeight: '600', color: colors.text },
  input: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: radius, padding: space(3), fontSize: 17, color: colors.text },
  button: { borderRadius: radius, paddingVertical: space(3.5), alignItems: 'center' },
  primary: { backgroundColor: colors.primary },
  secondary: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  danger: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.danger },
  buttonText: { fontSize: 17, fontWeight: '600', color: colors.primaryText },
  error: { color: colors.danger, fontSize: 15 },
  card: { backgroundColor: colors.card, borderRadius: radius, padding: space(4), gap: space(3), borderWidth: 1, borderColor: colors.border },
});
