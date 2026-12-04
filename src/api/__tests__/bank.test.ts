import { acceptImport, disconnectBank, linkBank, listInbox } from '../bank';
import { bankConfig } from '../../lib/config';
import { auth, db } from '../../lib/neon';

jest.mock('expo-constants', () => ({ __esModule: true, default: { get expoConfig() { return { extra: (globalThis as any).__extra }; } } }));
jest.mock('../../lib/neon', () => {
  const tables: Record<string, any[]> = {};
  const builder = (table: string) => {
    const b: any = new Proxy({}, {
      get(_t, prop) {
        if (prop === 'then') return (res: any) => res({ data: tables[table] ?? [], error: null, count: (tables[table] ?? []).length });
        return () => b;
      },
    });
    return b;
  };
  return {
    auth: { getJwt: jest.fn(async () => 'jwt-123') },
    db: { from: jest.fn((t: string) => builder(t)), rpc: jest.fn(), __tables: tables },
  };
});

const tables = (db as any).__tables as Record<string, any[]>;
const fetchMock = jest.fn();
beforeEach(() => {
  (globalThis as any).__extra = { tellerApplicationId: 'app_1', tellerEnv: 'sandbox', bankFunctionUrl: 'https://br-x-bank.compute.test' };
  fetchMock.mockReset();
  (global as any).fetch = fetchMock;
  for (const k of Object.keys(tables)) delete tables[k];
});

describe('bank api', () => {
  it('linkBank posts the enrollment to the function with the user’s JWT', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ linkId: 'l1', imported: 3 }), { status: 201 }));
    expect(await linkBank({ accessToken: 'tok_secret', enrollmentId: 'enr_1', institutionName: 'Chase' })).toEqual({ linkId: 'l1', imported: 3 });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://br-x-bank.compute.test/links');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer jwt-123');
    expect(JSON.parse(init.body)).toEqual({ accessToken: 'tok_secret', enrollmentId: 'enr_1', institutionName: 'Chase' });
    expect(auth.getJwt).toHaveBeenCalled();
  });

  it('maps a 404 from DELETE to a friendly error', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: 'not_found' }), { status: 404 }));
    await expect(disconnectBank('l1')).rejects.toThrow("That bank link wasn't found.");
  });

  it('maps teller_unavailable from the function', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: 'teller_unavailable' }), { status: 502 }));
    await expect(linkBank({ accessToken: 't', enrollmentId: 'e', institutionName: 'i' })).rejects.toThrow("Couldn't reach your bank. Try again in a bit.");
  });

  it('acceptImport calls the accept_import RPC and maps already_decided', async () => {
    (db.rpc as jest.Mock).mockResolvedValueOnce({ data: 'exp_1', error: null });
    expect(await acceptImport('imp_1', 'cat_1')).toBe('exp_1');
    expect(db.rpc).toHaveBeenCalledWith('accept_import', { p_id: 'imp_1', p_category: 'cat_1' });
    (db.rpc as jest.Mock).mockResolvedValueOnce({ data: null, error: { message: 'already_decided' } });
    await expect(acceptImport('imp_1', 'cat_1')).rejects.toThrow('Your partner already sorted this one.');
  });

  it('listInbox labels each purchase with its account and owner and attaches the closest possible match', async () => {
    tables.imported_transactions = [
      { id: 'i1', posted_on: '2026-12-05', amount_cents: 4210, merchant: "Trader Joe's", description: 'POS', teller_category: 'groceries', account_id: 'acc_1' },
      { id: 'i2', posted_on: '2026-12-06', amount_cents: 999, merchant: null, description: 'NETFLIX.COM', teller_category: null, account_id: 'acc_1' },
    ];
    tables.bank_accounts = [{ id: 'acc_1', name: 'Checking', last_four: '1234', link_id: 'l1' }];
    tables.bank_links = [{ id: 'l1', user_id: 'u2' }];
    tables.household_members = [{ user_id: 'u2', display_name: 'Sam', role: 'member' }];
    (db.rpc as jest.Mock).mockResolvedValueOnce({ data: [
      { import_id: 'i1', expense_id: 'e1', spent_on: '2026-12-04', category_id: 'c1' },
      { import_id: 'i1', expense_id: 'e2', spent_on: '2026-12-02', category_id: 'c2' },
    ], error: null });
    const items = await listInbox('h1', 'new');
    expect(items).toEqual([
      { id: 'i1', postedOn: '2026-12-05', amountCents: 4210, merchant: "Trader Joe's", description: 'POS', tellerCategory: 'groceries',
        accountName: 'Checking', lastFour: '1234', ownerName: 'Sam', match: { expenseId: 'e1', spentOn: '2026-12-04', categoryId: 'c1' } },
      { id: 'i2', postedOn: '2026-12-06', amountCents: 999, merchant: null, description: 'NETFLIX.COM', tellerCategory: null,
        accountName: 'Checking', lastFour: '1234', ownerName: 'Sam', match: null },
    ]);
    expect(db.rpc).toHaveBeenCalledWith('possible_matches', { p_household: 'h1' });
  });

  it('bankConfig is null when the Teller app id or function URL is missing', () => {
    expect(bankConfig()).toEqual({ tellerApplicationId: 'app_1', tellerEnv: 'sandbox', functionUrl: 'https://br-x-bank.compute.test' });
    (globalThis as any).__extra = { bankFunctionUrl: 'https://x' };
    expect(bankConfig()).toBeNull();
    (globalThis as any).__extra = { tellerApplicationId: 'app_1' };
    expect(bankConfig()).toBeNull();
  });

  it('leaves out banks you removed yourself', async () => {
    const { listBankLinks } = require('../bank');
    tables.bank_links = [
      { id: 'l1', user_id: 'u1', institution_name: 'Chase', teller_enrollment_id: 'e1', status: 'active', last_synced_at: null, last_error: null },
      { id: 'l2', user_id: 'u1', institution_name: 'Old Bank', teller_enrollment_id: 'e2', status: 'removed', last_synced_at: null, last_error: null },
    ];
    tables.bank_accounts = [];
    tables.household_members = [{ user_id: 'u1', display_name: 'J' }];
    expect((await listBankLinks('h1')).map((l: any) => l.institutionName)).toEqual(['Chase']);
  });
});
