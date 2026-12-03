import { addExpense, listExpenses, updateExpense } from '../expenses';
import { joinHousehold } from '../households';
import { db } from '../../lib/neon';

jest.mock('../../lib/neon', () => {
  const calls: any[] = [];
  const builder: any = new Proxy({}, {
    get(_t, prop) {
      if (prop === 'then') return (res: any) => res(builder.__result);
      if (prop === '__result') return (globalThis as any).__result ?? { data: [], error: null };
      return (...args: any[]) => { calls.push([prop, ...args]); return builder; };
    },
  });
  return { db: { from: jest.fn((t: string) => { calls.push(['from', t]); return builder; }), rpc: jest.fn(), __calls: calls } };
});

const calls = (db as any).__calls as any[];
beforeEach(() => { calls.length = 0; (globalThis as any).__result = { data: [], error: null }; });

describe('expenses api', () => {
  it('adds an expense dated today in local time by default', async () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 11, 31, 23, 30));
    (globalThis as any).__result = { data: { id: 'e1' }, error: null };
    await addExpense('h1', { categoryId: 'c', amountCents: 500 });
    expect(calls).toContainEqual(['insert', { household_id: 'h1', category_id: 'c', amount_cents: 500, spent_on: '2026-12-31', note: null }]);
    jest.useRealTimers();
  });

  it('lists one month, newest first, optionally by category', async () => {
    await listExpenses('h1', '2026-12-01', 'c');
    expect(calls).toEqual(expect.arrayContaining([
      ['from', 'expenses'], ['eq', 'household_id', 'h1'], ['gte', 'spent_on', '2026-12-01'], ['lt', 'spent_on', '2027-01-01'],
      ['eq', 'category_id', 'c'], ['order', 'spent_on', { ascending: false }],
    ]));
  });

  it('only sends the fields being changed', async () => {
    await updateExpense('e1', { amountCents: 900 });
    const update = calls.find((c) => c[0] === 'update')[1];
    expect(update).toEqual({ amount_cents: 900, updated_at: expect.any(String) });
  });

  it('maps database errors to friendly messages', async () => {
    (db.rpc as jest.Mock).mockResolvedValue({ data: null, error: { message: 'invalid_code' } });
    await expect(joinHousehold('ABC', 'Bo')).rejects.toThrow("That code didn't work — ask your partner for a new one.");
  });
});
