/** Money is always integer cents. String math only — never parseFloat. */

export type ParseResult = { ok: true; cents: number } | { ok: false; error: string };

const AMOUNT = /^(\d+)(?:\.(\d{1,2}))?$/;

export function parseCents(input: string): ParseResult {
  const cleaned = input.replace(/[,\s]/g, '');
  if (cleaned === '') return { ok: false, error: 'Enter an amount.' };
  const m = AMOUNT.exec(cleaned);
  if (!m) return { ok: false, error: 'Enter an amount like 12.50.' };
  const cents = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  if (cents <= 0) return { ok: false, error: 'Amount must be more than $0.' };
  return { ok: true, cents };
}

export function formatCents(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}$${dollars}.${String(abs % 100).padStart(2, '0')}`;
}

/** Like parseCents, but blank or zero means $0 (budgets can be empty). */
export function parseBudgetCents(input: string): ParseResult {
  const cleaned = input.replace(/[,\s]/g, '');
  if (cleaned === '' || /^0+(\.0{0,2})?$/.test(cleaned)) return { ok: true, cents: 0 };
  return parseCents(input);
}
