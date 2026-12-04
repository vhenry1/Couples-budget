import { OUTFLOW_SIGN, parseAmountCents, toImportRow } from '../../functions/bank/normalize';
import { tx } from './fixtures';

const checking = { type: 'depository' as const };
const card = { type: 'credit' as const };

describe('parseAmountCents', () => {
  it('keeps the sign and works in cents', () => {
    expect(parseAmountCents('-86.46')).toBe(-8646);
    expect(parseAmountCents('42.5')).toBe(4250);
    expect(parseAmountCents('7')).toBe(700);
    expect(parseAmountCents('+500.00')).toBe(50000);
  });
  it('rejects malformed amounts', () => {
    expect(() => parseAmountCents('1.234')).toThrow();
    expect(() => parseAmountCents('abc')).toThrow();
  });
});

describe('toImportRow', () => {
  it('imports a posted checking debit as a positive amount', () => {
    expect(toImportRow(tx({ id: 'txn_a', amount: '-12.50' }), checking)).toEqual({
      tellerId: 'txn_a', accountId: 'acc_1', postedOn: '2026-12-05', amountCents: 1250,
      description: 'POS PURCHASE TRADER JOES', merchant: "Trader Joe's", tellerCategory: 'groceries',
    });
  });

  it('ignores a checking deposit', () => {
    expect(toImportRow(tx({ amount: '500.00' }), checking)).toBeNull();
  });

  it('imports a posted credit card purchase', () => {
    const purchase = (OUTFLOW_SIGN.credit * 42.1).toFixed(2);
    expect(toImportRow(tx({ amount: purchase }), card)?.amountCents).toBe(4210);
  });

  it('ignores a credit card refund', () => {
    const refund = (-OUTFLOW_SIGN.credit * 42.1).toFixed(2);
    expect(toImportRow(tx({ amount: refund }), card)).toBeNull();
  });

  it.each([
    ['pending', { status: 'pending' as const }],
    ['transfer', { type: 'transfer' }],
    ['payment', { type: 'payment' }],
    ['income', { category: 'income' }],
    ['zero', { amount: '0.00' }],
  ])('ignores %s', (_n, o) => {
    expect(toImportRow(tx(o), checking)).toBeNull();
  });

  it('imports card purchases, which Teller types as card_payment', () => {
    expect(toImportRow(tx({ type: 'card_payment', amount: '-9.99' }), checking)?.amountCents).toBe(999);
  });

  it('uses counterparty name as merchant, falling back to null', () => {
    expect(toImportRow(tx({ merchant: null }), checking)?.merchant).toBeNull();
    expect(toImportRow(tx({ merchant: '  ' }), checking)?.merchant).toBeNull();
  });
});

describe('signCheck', () => {
  it('flags income that would be counted as spending', async () => {
    const { signCheck } = await import('../../functions/bank/normalize');
    expect(signCheck([tx({ amount: '2500.00', category: 'income', type: 'deposit' })], checking).incomeAsSpending).toBe(0);
    expect(signCheck([tx({ amount: '-2500.00', category: 'income', type: 'deposit' })], checking).incomeAsSpending).toBe(1);
    expect(signCheck([tx({ amount: '-5.00' }), tx({ amount: '7.00' })], checking).purchases).toBe(1);
  });
});
