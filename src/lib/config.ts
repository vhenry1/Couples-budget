import Constants from 'expo-constants';

/** Public Neon URLs, injected by app.config.ts from the env vars `neon deploy` writes. */
export function neonConfig(): { authUrl: string; dataApiUrl: string } {
  const extra = (Constants.expoConfig?.extra ?? {}) as { neonAuthUrl?: string; neonDataApiUrl?: string };
  if (!extra.neonAuthUrl || !extra.neonDataApiUrl) {
    throw new Error('Neon is not configured: run `neon deploy` so .env.local has NEON_AUTH_BASE_URL and NEON_DATA_API_URL, then restart Expo.');
  }
  return { authUrl: extra.neonAuthUrl, dataApiUrl: extra.neonDataApiUrl };
}

export type BankConfig = { tellerApplicationId: string; tellerEnv: 'sandbox' | 'development' | 'production'; functionUrl: string };

/** Teller + bank function settings, or null when bank import isn't set up (the UI then hides it). */
export function bankConfig(): BankConfig | null {
  const extra = (Constants.expoConfig?.extra ?? {}) as { tellerApplicationId?: string; tellerEnv?: string; bankFunctionUrl?: string };
  if (!extra.tellerApplicationId || !extra.bankFunctionUrl) return null;
  const env = extra.tellerEnv === 'development' || extra.tellerEnv === 'production' ? extra.tellerEnv : 'sandbox';
  return { tellerApplicationId: extra.tellerApplicationId, tellerEnv: env, functionUrl: extra.bankFunctionUrl.replace(/\/$/, '') };
}
