import { router, Stack } from 'expo-router';
import { Pressable, Text } from 'react-native';
import { colors } from '@/components/theme';
import { useHousehold } from '@/hooks/useHousehold';

function SettingsLink() {
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push('/settings')} hitSlop={10}>
      <Text style={{ color: colors.primary, fontSize: 16 }}>Settings</Text>
    </Pressable>
  );
}

export default function AppLayout() {
  const household = useHousehold();
  return (
    <Stack screenOptions={{
      headerTintColor: colors.primary, headerStyle: { backgroundColor: colors.bg },
      headerShadowVisible: false, contentStyle: { backgroundColor: colors.bg },
    }}>
      <Stack.Screen name="index" options={{ title: household.data?.name ?? '', headerRight: () => <SettingsLink /> }} />
      <Stack.Screen name="add-expense" options={{ title: 'Add expense', presentation: 'modal' }} />
      <Stack.Screen name="expenses" options={{ title: 'Expenses' }} />
      <Stack.Screen name="expense/[id]" options={{ title: 'Edit expense' }} />
      <Stack.Screen name="budget" options={{ title: 'Budget' }} />
      <Stack.Screen name="settings" options={{ title: 'Settings' }} />
      <Stack.Screen name="bank" options={{ title: 'Bank accounts' }} />
      <Stack.Screen name="inbox" options={{ title: 'Inbox' }} />
    </Stack>
  );
}
