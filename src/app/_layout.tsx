import { QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, AppState, View } from 'react-native';
import { colors } from '@/components/theme';
import { Button, ErrorText, Muted } from '@/components/ui';
import { createQueryClient, wireAppFocus } from '@/lib/queryClient';
import { useHousehold } from '@/hooks/useHousehold';
import { useSession } from '@/hooks/useSession';
import { resolveRoute } from '@/lib/routing';

function Routes() {
  const session = useSession();
  const household = useHousehold();
  const route = resolveRoute({
    sessionLoading: session.isPending, sessionError: session.isError, session: session.data,
    householdLoading: !!session.data && household.isPending, householdError: household.isError, household: household.data,
  });

  if (route === 'error') {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24, backgroundColor: colors.bg }}>
        <Muted>We couldn't load your budget.</Muted>
        <ErrorText error={session.error ?? household.error} />
        <Button title="Try again" onPress={() => { void session.refetch(); void household.refetch(); }} />
      </View>
    );
  }

  if (route === 'loading') {
    return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}><ActivityIndicator /></View>;
  }

  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
      <Stack.Protected guard={route === 'auth'}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
      <Stack.Protected guard={route === 'setup'}>
        <Stack.Screen name="setup" />
      </Stack.Protected>
      <Stack.Protected guard={route === 'app'}>
        <Stack.Screen name="(app)" />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  const [client] = useState(createQueryClient);
  useEffect(() => {
    const sub = wireAppFocus(AppState);
    return () => sub.remove();
  }, []);
  return (
    <QueryClientProvider client={client}>
      <Routes />
    </QueryClientProvider>
  );
}
