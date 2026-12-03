import { focusManager, QueryClient } from '@tanstack/react-query';
import type { AppStateStatus, NativeEventSubscription } from 'react-native';

type AppStateLike = { addEventListener(type: 'change', l: (s: AppStateStatus) => void): NativeEventSubscription };

/** React Native has no window focus: tell React Query when the app returns to the foreground so data refreshes. */
export function wireAppFocus(appState: AppStateLike) {
  return appState.addEventListener('change', (status) => focusManager.setFocused(status === 'active'));
}

export function createQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { staleTime: 10_000 } } });
}
