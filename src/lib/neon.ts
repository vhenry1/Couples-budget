/** The one Neon client. Only the two public URLs are used here; owner credentials never ship in the app. */
import { createClient } from '@neondatabase/neon-js';
import * as SecureStore from 'expo-secure-store';
import { createAuth } from './auth';

export const auth = createAuth(process.env.EXPO_PUBLIC_NEON_AUTH_URL!, { store: SecureStore });

export const db = createClient({
  dataApi: { url: process.env.EXPO_PUBLIC_NEON_DATA_API_URL!, getToken: auth.getJwt },
});
