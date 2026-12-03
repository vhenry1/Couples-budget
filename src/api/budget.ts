import { db } from '../lib/neon';
import { AppError, unwrap } from '../lib/errors';

export type CategoryLine = {
  categoryId: string; name: string; color: string;
  budgetedCents: number; carriedCents: number; spentCents: number; availableCents: number;
};
export type MonthSummary = {
  budgetId: string | null;
  lines: CategoryLine[];
  totalCents: number; availableCents: number; spentCents: number; assignedCents: number;
};

/** Makes sure the month has a budget (copying the previous month forward). Null before the first budget month. */
export async function ensureMonth(householdId: string, month: string): Promise<string | null> {
  return unwrap(await db.rpc('ensure_month_budget', { p_household: householdId, p_month: month })) as string | null;
}

export async function monthSummary(householdId: string, month: string): Promise<MonthSummary> {
  const budgetId = await ensureMonth(householdId, month);
  const args = { p_household: householdId, p_month: month };
  const [lines, totals] = await Promise.all([db.rpc('month_summary', args), db.rpc('month_totals', args)]);
  const t = (unwrap(totals) as any[])[0];
  return {
    budgetId,
    lines: (unwrap(lines) as any[]).map((r) => ({
      categoryId: r.category_id, name: r.name, color: r.color,
      budgetedCents: Number(r.budgeted_cents), carriedCents: Number(r.carried_cents),
      spentCents: Number(r.spent_cents), availableCents: Number(r.available_cents),
    })),
    totalCents: Number(t.total_cents), availableCents: Number(t.available_cents),
    spentCents: Number(t.spent_cents), assignedCents: Number(t.assigned_cents),
  };
}

/** Sets the month's total and each category's amount (amounts keyed by category id, in cents). */
export async function saveMonthBudget(
  householdId: string, month: string, totalCents: number, amounts: Record<string, number>,
): Promise<void> {
  const budgetId = await ensureMonth(householdId, month);
  if (!budgetId) throw new AppError('before_first_month', "Budgets start from your first month — pick a later month.");
  unwrap(await db.from('monthly_budgets').update({ total_cents: totalCents }).eq('id', budgetId));
  const rows = Object.entries(amounts).map(([categoryId, cents]) => ({
    monthly_budget_id: budgetId, category_id: categoryId, amount_cents: cents,
  }));
  if (rows.length) unwrap(await db.from('category_budgets').upsert(rows, { onConflict: 'monthly_budget_id,category_id' }));
}
