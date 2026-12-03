import type { PGlite } from '@electric-sql/pglite';
import { asUser } from './pglite';

export type Seeded = { household: string; category: string; budget: string; expense: string; invite: string };

/** Signs in as `user`, creates a household with one category, a December budget, one expense and an invite. */
export async function seedHousehold(db: PGlite, user: string, name: string): Promise<Seeded> {
  return asUser(db, user, async (q) => {
    const [{ id: household }] = await q(`select public.create_household($1, $2) as id`, [name, name + ' person']);
    const [{ id: category }] = await q(
      `insert into categories(household_id, name, color) values ($1, 'Fun', '#f0a') returning id`, [household]);
    const [{ id: budget }] = await q(
      `insert into monthly_budgets(household_id, month, total_cents) values ($1, '2026-12-01', 300000) returning id`, [household]);
    await q(`insert into category_budgets(monthly_budget_id, category_id, amount_cents) values ($1, $2, 20000)`, [budget, category]);
    const [{ id: expense }] = await q(
      `insert into expenses(household_id, category_id, amount_cents, spent_on) values ($1, $2, 1500, '2026-12-03') returning id`,
      [household, category]);
    const [{ code: invite }] = await q(`select public.create_invite() as code`);
    return { household, category, budget, expense, invite };
  });
}
