import type { TellerTransaction } from '../../functions/bank/teller';

let n = 0;
export function tx(o: Partial<TellerTransaction> & { category?: string | null; merchant?: string | null } = {}): TellerTransaction {
  const { category = 'groceries', merchant = "Trader Joe's", ...rest } = o;
  return {
    id: `txn_${++n}`, account_id: 'acc_1', amount: '-42.10', date: '2026-12-05', description: 'POS PURCHASE TRADER JOES',
    status: 'posted', type: 'card_purchase',
    details: { category, counterparty: merchant === null ? null : { name: merchant } },
    ...rest,
  };
}
