/** The one Neon client. Only the two public URLs are used here; owner credentials never ship in the app. */
import { createClient } from '@neondatabase/neon-js';
import * as SecureStore from 'expo-secure-store';
import { createAuth } from './auth';
import { neonConfig } from './config';

const { authUrl, dataApiUrl } = neonConfig();

export const auth = createAuth(authUrl, { store: SecureStore });

export const db = createClient({
  dataApi: { url: dataApiUrl, getToken: auth.getJwt },
});
