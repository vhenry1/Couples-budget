import Constants from 'expo-constants';

/** Public Neon URLs, injected by app.config.ts from the env vars `neon deploy` writes. */
export function neonConfig(): { authUrl: string; dataApiUrl: string } {
  const extra = (Constants.expoConfig?.extra ?? {}) as { neonAuthUrl?: string; neonDataApiUrl?: string };
  if (!extra.neonAuthUrl || !extra.neonDataApiUrl) {
    throw new Error('Neon is not configured: run `neon deploy` so .env.local has NEON_AUTH_BASE_URL and NEON_DATA_API_URL, then restart Expo.');
  }
  return { authUrl: extra.neonAuthUrl, dataApiUrl: extra.neonDataApiUrl };
}
