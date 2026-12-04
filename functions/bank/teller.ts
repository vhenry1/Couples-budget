/** Minimal Teller API client. Only this function ever holds access tokens or the client certificate. */
import { Agent, fetch as undiciFetch } from 'undici';

export type TellerEnv = 'sandbox' | 'development' | 'production';

export type TellerAccount = {
  id: string; enrollment_id: string; name: string; last_four: string;
  type: 'depository' | 'credit'; subtype: string; status: 'open' | 'closed';
  institution: { id: string; name: string };
};

export type TellerTransaction = {
  id: string; account_id: string; amount: string; date: string; description: string;
  status: 'posted' | 'pending'; type: string;
  details: { category: string | null; counterparty: { name: string | null } | null };
};

export class TellerError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
    this.name = 'TellerError';
  }
}

/** Teller answers 404 `enrollment.disconnected.*` when the person must reconnect their bank. */
export const isDisconnected = (e: unknown): e is TellerError =>
  e instanceof TellerError && e.code.startsWith('enrollment.disconnected');

const BASE = 'https://api.teller.io';
const PAGE = 250;

export function createTeller(opts: { env: TellerEnv; cert?: string; key?: string; fetch?: typeof fetch }) {
  // Development and production require mTLS; tokens are useless without the app's certificate.
  if (opts.env !== 'sandbox' && !(opts.cert && opts.key)) throw new Error('teller_cert_required');

  const dispatcher = opts.cert && opts.key ? new Agent({ connect: { cert: opts.cert, key: opts.key } }) : undefined;
  const doFetch: typeof fetch = opts.fetch
    ?? ((input, init) => undiciFetch(input as string, { ...(init as object), dispatcher }) as unknown as Promise<Response>);

  async function call<T>(token: string, path: string, init: { method?: string } = {}): Promise<T> {
    const res = await doFetch(`${BASE}${path}`, {
      method: init.method ?? 'GET',
      headers: { Authorization: `Basic ${Buffer.from(`${token}:`).toString('base64')}`, Accept: 'application/json' },
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
      throw new TellerError(res.status, body?.error?.code ?? `http_${res.status}`, body?.error?.message ?? res.statusText);
    }
    return (res.status === 204 ? undefined : await res.json()) as T;
  }

  return {
    listAccounts: (token: string) => call<TellerAccount[]>(token, '/accounts'),

    async listTransactions(token: string, accountId: string, startDate: string): Promise<TellerTransaction[]> {
      const all: TellerTransaction[] = [];
      let fromId: string | undefined;
      for (;;) {
        const q = new URLSearchParams({ start_date: startDate, count: String(PAGE) });
        if (fromId) q.set('from_id', fromId);
        const page = await call<TellerTransaction[]>(token, `/accounts/${encodeURIComponent(accountId)}/transactions?${q}`);
        all.push(...page);
        if (page.length < PAGE) return all;
        fromId = page[page.length - 1].id;
      }
    },

    disconnect: (token: string) => call<void>(token, '/accounts', { method: 'DELETE' }),
  };
}

export type Teller = ReturnType<typeof createTeller>;
