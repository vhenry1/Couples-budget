import type { TellerAccount, TellerTransaction } from './teller';

/**
 * Which sign means "money going out", per account type. Teller's docs don't state the convention;
 * `npm run verify:bank` prints sandbox samples to confirm it. Only this constant changes if it's wrong.
 */
export const OUTFLOW_SIGN = { depository: -1, credit: 1 } as const;

// Teller types card purchases as `card_payment`, so that must NOT be skipped. Money moving between
// your own accounts is skipped; a card bill paid from checking may still show up — it can be skipped in the inbox.
const SKIP_TYPES = new Set(['transfer', 'payment']);

export type ImportRow = {
  tellerId: string; accountId: string; postedOn: string; amountCents: number;
  description: string; merchant: string | null; tellerCategory: string | null;
};

/** Signed decimal string → integer cents, using string math only. */
export function parseAmountCents(amount: string): number {
  const m = /^([+-]?)(\d+)(?:\.(\d{1,2}))?$/.exec(amount.trim());
  if (!m) throw new Error(`bad_amount: ${amount}`);
  const cents = Number(m[2]) * 100 + Number((m[3] ?? '').padEnd(2, '0'));
  return m[1] === '-' ? -cents : cents;
}

/** A posted purchase (money out, not a transfer/payment/income) as an inbox row; anything else → null. */
export function toImportRow(tx: TellerTransaction, account: Pick<TellerAccount, 'type'>): ImportRow | null {
  if (tx.status !== 'posted' || SKIP_TYPES.has(tx.type) || tx.details?.category === 'income') return null;
  const outflow = parseAmountCents(tx.amount) * OUTFLOW_SIGN[account.type];
  if (outflow <= 0) return null;
  const merchant = tx.details?.counterparty?.name?.trim() || null;
  return {
    tellerId: tx.id, accountId: tx.account_id, postedOn: tx.date, amountCents: outflow,
    description: tx.description, merchant, tellerCategory: tx.details?.category ?? null,
  };
}

/** For the live check: how many look like purchases, and how many income items would wrongly count as spending. */
export function signCheck(txs: TellerTransaction[], account: Pick<TellerAccount, 'type'>): { purchases: number; incomeAsSpending: number } {
  let purchases = 0;
  let incomeAsSpending = 0;
  for (const tx of txs) {
    let outflow: number;
    try { outflow = parseAmountCents(tx.amount) * OUTFLOW_SIGN[account.type]; } catch { continue; }
    if (tx.details?.category === 'income' && outflow > 0) incomeAsSpending++;
    if (toImportRow(tx, account)) purchases++;
  }
  return { purchases, incomeAsSpending };
}
