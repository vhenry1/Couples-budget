import { functionBaseUrl } from '@neon/env';
import type { ConfigContext, ExpoConfig } from 'expo/config';

/** The bank function's URL: BANK_FUNCTION_URL if set, else built from the Neon branch env `neon env pull` writes. */
function bankFunctionUrl(): string | undefined {
  if (process.env.BANK_FUNCTION_URL) return process.env.BANK_FUNCTION_URL;
  try {
    return functionBaseUrl('bank');
  } catch {
    return undefined;
  }
}

/**
 * `neon deploy` writes NEON_AUTH_BASE_URL and NEON_DATA_API_URL to .env.local, which Expo loads before
 * this runs. Only public values reach the app bundle (Neon URLs, Teller app id, bank function URL);
 * DATABASE_URL, Teller certificates and the token key never do.
 */
export default ({ config }: ConfigContext): ExpoConfig => ({
  ...(config as ExpoConfig),
  extra: {
    ...config.extra,
    neonAuthUrl: process.env.NEON_AUTH_BASE_URL,
    neonDataApiUrl: process.env.NEON_DATA_API_URL,
    tellerApplicationId: process.env.TELLER_APPLICATION_ID,
    tellerEnv: process.env.TELLER_ENV ?? 'sandbox',
    bankFunctionUrl: bankFunctionUrl(),
  },
});
