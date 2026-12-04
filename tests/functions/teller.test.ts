import { createTeller, isDisconnected, TellerError } from '../../functions/bank/teller';
import { tx } from './fixtures';

function fakeFetch(handler: (url: URL, init: RequestInit) => Response) {
  const calls: { url: URL; init: RequestInit }[] = [];
  const f = vi.fn(async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    calls.push({ url, init });
    return handler(url, init);
  });
  return { f: f as unknown as typeof fetch, calls };
}

describe('Teller client', () => {
  it('sends Basic auth with the token and empty password', async () => {
    const { f, calls } = fakeFetch(() => Response.json([]));
    await createTeller({ env: 'sandbox', fetch: f }).listAccounts('tok_1');
    expect(calls[0].url.href).toBe('https://api.teller.io/accounts');
    expect((calls[0].init.headers as Record<string, string>).Authorization)
      .toBe(`Basic ${Buffer.from('tok_1:').toString('base64')}`);
  });

  it('pages transactions with from_id until a short page', async () => {
    const page1 = Array.from({ length: 250 }, () => tx());
    const page2 = [tx(), tx()];
    const { f, calls } = fakeFetch((url) => Response.json(url.searchParams.get('from_id') ? page2 : page1));
    const all = await createTeller({ env: 'sandbox', fetch: f }).listTransactions('tok', 'acc_1', '2026-12-01');
    expect(all).toHaveLength(252);
    expect(calls[0].url.pathname).toBe('/accounts/acc_1/transactions');
    expect(calls[0].url.searchParams.get('start_date')).toBe('2026-12-01');
    expect(calls[0].url.searchParams.get('count')).toBe('250');
    expect(calls[1].url.searchParams.get('from_id')).toBe(page1[249].id);
    expect(calls).toHaveLength(2);
  });

  it('turns a 404 enrollment.disconnected.* into a TellerError that isDisconnected', async () => {
    const { f } = fakeFetch(() => Response.json(
      { error: { code: 'enrollment.disconnected.user_action.mfa_required', message: 'User MFA is required.' } }, { status: 404 }));
    const err = await createTeller({ env: 'sandbox', fetch: f }).listAccounts('tok').catch((e) => e);
    expect(err).toBeInstanceOf(TellerError);
    expect(err).toMatchObject({ status: 404, code: 'enrollment.disconnected.user_action.mfa_required' });
    expect(isDisconnected(err)).toBe(true);
    expect(isDisconnected(new TellerError(500, 'internal', 'x'))).toBe(false);
  });

  it('disconnect deletes all accounts for the token', async () => {
    const { f, calls } = fakeFetch(() => new Response(null, { status: 204 }));
    await createTeller({ env: 'sandbox', fetch: f }).disconnect('tok');
    expect(calls[0].init.method).toBe('DELETE');
    expect(calls[0].url.pathname).toBe('/accounts');
  });

  it('refuses development or production without a certificate', () => {
    expect(() => createTeller({ env: 'development' })).toThrow(/teller_cert_required/);
    expect(() => createTeller({ env: 'production', cert: 'x' })).toThrow(/teller_cert_required/);
  });
});
