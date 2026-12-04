import type { TellerAccount, TellerTransaction } from './teller';

/**
 * Which sign means "money going out", per account type. Teller's docs don't state the convention;
 * `npm run verify:bank` prints sandbox samples to confirm it. Only this constant changes if it's wrong.
 */
export const OUTFLOW_SIGN = { depository: -1, credit: 1 } as const;

const SKIP_TYPES = new Set(['transfer', 'card_payment', 'payment']);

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
