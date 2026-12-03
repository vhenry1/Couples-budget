import { db } from '../lib/neon';
import { unwrap } from '../lib/errors';
import { addMonths, toLocalDate } from '../lib/dates';

export type Expense = {
  id: string; categoryId: string; amountCents: number; spentOn: string;
  note: string | null; createdBy: string; createdAt: string;
};
export type NewExpense = { categoryId: string; amountCents: number; spentOn?: string; note?: string | null };
export type ExpensePatch = Partial<Pick<Expense, 'categoryId' | 'amountCents' | 'spentOn' | 'note'>>;

const fromRow = (r: any): Expense => ({
  id: r.id, categoryId: r.category_id, amountCents: Number(r.amount_cents), spentOn: r.spent_on,
  note: r.note, createdBy: r.created_by, createdAt: r.created_at,
});

export async function listExpenses(householdId: string, month: string, categoryId?: string): Promise<Expense[]> {
  let q = db.from('expenses').select('id, category_id, amount_cents, spent_on, note, created_by, created_at')
    .eq('household_id', householdId).gte('spent_on', month).lt('spent_on', addMonths(month, 1));
  if (categoryId) q = q.eq('category_id', categoryId);
  const rows = unwrap(await q.order('spent_on', { ascending: false }).order('created_at', { ascending: false }));
  return (rows as any[]).map(fromRow);
}

export async function getExpense(id: string): Promise<Expense> {
  return fromRow(unwrap(await db.from('expenses')
    .select('id, category_id, amount_cents, spent_on, note, created_by, created_at').eq('id', id).single()));
}

export async function addExpense(householdId: string, e: NewExpense): Promise<void> {
  unwrap(await db.from('expenses').insert({
    household_id: householdId, category_id: e.categoryId, amount_cents: e.amountCents,
    spent_on: e.spentOn ?? toLocalDate(new Date()), note: e.note?.trim() || null,
  }));
}

export async function updateExpense(id: string, patch: ExpensePatch): Promise<void> {
  const row: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.categoryId !== undefined) row.category_id = patch.categoryId;
  if (patch.amountCents !== undefined) row.amount_cents = patch.amountCents;
  if (patch.spentOn !== undefined) row.spent_on = patch.spentOn;
  if (patch.note !== undefined) row.note = patch.note?.trim() || null;
  unwrap(await db.from('expenses').update(row).eq('id', id));
}

export async function deleteExpense(id: string): Promise<void> {
  unwrap(await db.from('expenses').delete().eq('id', id));
}
