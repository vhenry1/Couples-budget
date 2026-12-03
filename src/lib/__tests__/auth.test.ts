import { createAuth, type KeyValueStore } from '../auth';

const COOKIE = '__Secure-neon-auth.session_token=abc.sig; Path=/; HttpOnly; Secure; SameSite=None';
const user = { id: 'u1', email: 'j@example.com', name: 'J' };

function setup() {
  const mem = new Map<string, string>();
  const store: KeyValueStore = {
    getItemAsync: async (k) => mem.get(k) ?? null,
    setItemAsync: async (k, v) => void mem.set(k, v),
    deleteItemAsync: async (k) => void mem.delete(k),
  };
  let now = 0;
  let expired = false;
  const fetch = jest.fn(async (url: string, init?: RequestInit) => {
    const path = url.replace('https://auth.test', '');
    if (path === '/sign-in/email') {
      const body = JSON.parse(String(init!.body));
      if (body.password !== 'right') return new Response(JSON.stringify({ code: 'INVALID_EMAIL_OR_PASSWORD' }), { status: 401 });
      return new Response(JSON.stringify({ user }), { status: 200, headers: { 'set-cookie': COOKIE } });
    }
    if (path === '/sign-up/email') {
      return new Response(JSON.stringify({ user }), { status: 200, headers: { 'set-cookie': COOKIE } });
    }
    if (path === '/token') return new Response(JSON.stringify({ token: `jwt-${now}` }), { status: 200 });
    if (path === '/get-session') return new Response(JSON.stringify(expired ? null : { user }), { status: 200 });
    if (path === '/sign-out') return new Response('{}', { status: 200 });
    return new Response('{}', { status: 404 });
  });
  const auth = createAuth('https://auth.test', { fetch: fetch as any, store, now: () => now });
  return { auth, fetch, mem, tick: (ms: number) => { now += ms; }, expire: () => { expired = true; } };
}

describe('auth', () => {
  it('signs in, keeps the session cookie, and sends it back', async () => {
    const { auth, fetch, mem } = setup();
    expect(await auth.signIn('j@example.com', 'right')).toEqual(user);
    expect([...mem.values()]).toEqual(['__Secure-neon-auth.session_token=abc.sig']);
    expect(await auth.getJwt()).toBe('jwt-0');
    const [, init] = fetch.mock.calls.find(([u]) => u.endsWith('/token'))!;
    expect((init!.headers as Record<string, string>).Cookie).toBe('__Secure-neon-auth.session_token=abc.sig');
    expect(init!.credentials).toBe('omit');
  });

  it('caches the JWT and refreshes it before it expires', async () => {
    const { auth, fetch, tick } = setup();
    await auth.signIn('j@example.com', 'right');
    await auth.getJwt();
    tick(60_000);
    expect(await auth.getJwt()).toBe('jwt-0');
    tick(13 * 60_000); // JWTs last 15 minutes; refresh after 12
    expect(await auth.getJwt()).toBe(`jwt-${14 * 60_000}`);
    expect(fetch.mock.calls.filter(([u]) => u.endsWith('/token'))).toHaveLength(2);
  });

  it('maps wrong passwords to a friendly error', async () => {
    const { auth } = setup();
    await expect(auth.signIn('j@example.com', 'wrong')).rejects.toThrow('Wrong email or password.');
  });

  it('has no session or token when signed out', async () => {
    const { auth, mem } = setup();
    await auth.signUp('j@example.com', 'right', 'J');
    await auth.signOut();
    expect(mem.size).toBe(0);
    expect(await auth.getSession()).toBeNull();
    expect(await auth.getJwt()).toBeNull();
  });

  it('forgets a dead session so signing in again works', async () => {
    const { auth, mem, expire, fetch } = setup();
    await auth.signIn('j@example.com', 'right');
    expire();
    expect(await auth.getSession()).toBeNull();
    expect(mem.size).toBe(0);
    fetch.mockClear();
    await auth.signIn('j@example.com', 'right');
    const [, init] = fetch.mock.calls.find(([u]) => u.endsWith('/sign-in/email'))!;
    expect((init!.headers as Record<string, string>).Cookie).toBeUndefined();
  });

  it('never sends a stale cookie when signing in', async () => {
    const { auth, mem, fetch } = setup();
    mem.set('neon_auth_session_cookie', '__Secure-neon-auth.session_token=old.sig');
    await auth.signIn('j@example.com', 'right');
    const [, init] = fetch.mock.calls.find(([u]) => u.endsWith('/sign-in/email'))!;
    expect((init!.headers as Record<string, string>).Cookie).toBeUndefined();
  });

  it('sends an Origin header on POSTs that carry the session', async () => {
    const { auth, fetch } = setup();
    await auth.signIn('j@example.com', 'right');
    await auth.signOut();
    const [, init] = fetch.mock.calls.find(([u]) => u.endsWith('/sign-out'))!;
    expect((init!.headers as Record<string, string>).Origin).toBe('https://auth.test');
  });
});
