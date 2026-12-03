import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react-native';
import type { ReactElement } from 'react';

/** Renders with a fresh query client: no retries (errors show immediately) and no cache timers left running. */
export async function renderWithClient(ui: ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: Infinity } },
  });
  const result = await render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
  return { client, ...result };
}
