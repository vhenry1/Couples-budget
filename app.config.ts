import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * `neon deploy` writes NEON_AUTH_BASE_URL and NEON_DATA_API_URL to .env.local, which Expo loads before
 * this runs. Only these two public URLs reach the app bundle; DATABASE_URL never does.
 */
export default ({ config }: ConfigContext): ExpoConfig => ({
  ...(config as ExpoConfig),
  extra: {
    ...config.extra,
    neonAuthUrl: process.env.NEON_AUTH_BASE_URL,
    neonDataApiUrl: process.env.NEON_DATA_API_URL,
  },
});
