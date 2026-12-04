import type { Teller, TellerAccount, TellerTransaction } from '../../functions/bank/teller';

export function account(o: Partial<TellerAccount> = {}): TellerAccount {
  return {
    id: 'acc_1', enrollment_id: 'enr_1', name: 'Checking', last_four: '1234', type: 'depository', subtype: 'checking',
    status: 'open', institution: { id: 'chase', name: 'Chase' }, ...o,
  };
}

/** In-memory Teller keyed by access token. `fail[token]` makes every call for that token throw. */
export function fakeTeller(data: Record<string, { accounts: TellerAccount[]; txs: TellerTransaction[] }>) {
  const fail: Record<string, Error> = {};
  const calls: { op: string; token: string; accountId?: string; startDate?: string }[] = [];
  const get = (token: string) => {
    if (fail[token]) throw fail[token];
    const d = data[token];
    if (!d) throw new Error(`unknown token ${token}`);
    return d;
  };
  const teller: Teller = {
    async listAccounts(token) { calls.push({ op: 'accounts', token }); return get(token).accounts; },
    async listTransactions(token, accountId, startDate) {
      calls.push({ op: 'transactions', token, accountId, startDate });
      return get(token).txs.filter((t) => t.account_id === accountId && t.date >= startDate);
    },
    async disconnect(token) { calls.push({ op: 'disconnect', token }); get(token); },
  };
  return { teller, calls, fail, data };
}
