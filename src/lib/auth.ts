/**
 * Email/password auth against Neon Managed Better Auth's REST endpoints.
 *
 * The browser SDK relies on an HTTP-only cookie, which React Native can't manage
 * reliably, so we keep the session cookie ourselves in secure storage, send it
 * explicitly, and exchange it for a short-lived JWT for the Data API.
 */
import { AppError } from './errors';

export type KeyValueStore = {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
};

export type SessionUser = { id: string; email: string; name: string };

const COOKIE_KEY = 'neon_auth_session_cookie';
const JWT_REFRESH_MS = 12 * 60_000; // Managed Better Auth JWTs expire after 15 minutes.

type Deps = { fetch?: typeof fetch; store: KeyValueStore; now?: () => number };

export function createAuth(baseUrl: string, { fetch: f = fetch, store, now = Date.now }: Deps) {
  let jwt: { value: string; at: number } | null = null;

  const cookie = () => store.getItemAsync(COOKIE_KEY);

  async function call(path: string, init: { method?: string; body?: unknown } = {}) {
    const c = await cookie();
    return f(`${baseUrl}${path}`, {
      method: init.method ?? 'GET',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json', ...(c ? { Cookie: c } : {}) },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  }

  async function saveCookie(res: Response) {
    const header = res.headers.get('set-cookie') ?? '';
    const match = /(__Secure-neon-auth\.session_token|neon-auth\.session_token)=([^;,\s]+)/.exec(header);
    if (!match) throw new AppError('no_session', 'Signed in, but no session came back. Please try again.');
    await store.setItemAsync(COOKIE_KEY, `${match[1]}=${match[2]}`);
    jwt = null;
  }

  async function authenticate(path: string, body: object): Promise<SessionUser> {
    const res = await call(path, { method: 'POST', body });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const code = String(json.code ?? '');
      if (code.includes('INVALID_EMAIL_OR_PASSWORD')) throw new AppError('invalid_credentials', 'Wrong email or password.');
      if (code.includes('USER_ALREADY_EXISTS')) throw new AppError('user_exists', 'An account with that email already exists.');
      throw new AppError('auth_failed', json.message ?? 'Sign-in failed. Please try again.');
    }
    await saveCookie(res);
    return json.user as SessionUser;
  }

  return {
    signUp: (email: string, password: string, name: string) => authenticate('/sign-up/email', { email, password, name }),
    signIn: (email: string, password: string) => authenticate('/sign-in/email', { email, password }),

    async signOut(): Promise<void> {
      if (await cookie()) await call('/sign-out', { method: 'POST', body: {} }).catch(() => undefined);
      await store.deleteItemAsync(COOKIE_KEY);
      jwt = null;
    },

    async getSession(): Promise<SessionUser | null> {
      if (!(await cookie())) return null;
      const res = await call('/get-session');
      if (!res.ok) return null;
      const json = await res.json().catch(() => null);
      return json?.user ?? null;
    },

    /** JWT for the Data API, or null when signed out. Cached until shortly before expiry. */
    async getJwt(): Promise<string | null> {
      if (jwt && now() - jwt.at < JWT_REFRESH_MS) return jwt.value;
      if (!(await cookie())) return null;
      const res = await call('/token');
      if (!res.ok) return null;
      const { token } = await res.json();
      jwt = { value: token, at: now() };
      return token;
    },
  };
}

export type Auth = ReturnType<typeof createAuth>;
