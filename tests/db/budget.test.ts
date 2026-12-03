import type { PGlite } from '@electric-sql/pglite';
import { asUser, freshDb } from './pglite';
import { seedHousehold, type Seeded } from './seed';

// Seed: household with category Fun, Dec 2026 budget total 300000 with Fun 20000, one Fun expense of 1500 on 2026-12-03.
let db: PGlite;
let A: Seeded;
beforeEach(async () => {
  db = await freshDb();
  A = await seedHousehold(db, 'user-a', 'A');
});

const as = (user: string) => (sql: string, params: unknown[] = []) => asUser(db, user, (q) => q(sql, params));
const a = as('user-a');
const ensure = (month: string, user = 'user-a') =>
  as(user)(`select public.ensure_month_budget($1, $2) as id`, [A.household, month]).then((r) => r[0].id as string | null);
const summary = (month: string) => a(`select * from public.month_summary($1, $2)`, [A.household, month]);
const fun = async (month: string) => (await summary(month)).find((r) => r.category_id === A.category);
const totals = (month: string) => a(`select * from public.month_totals($1, $2)`, [A.household, month]).then((r) => r[0]);
const spend = (cents: number, on: string) => a(
  `insert into expenses(household_id, category_id, amount_cents, spent_on) values ($1, $2, $3, $4)`, [A.household, A.category, cents, on]);
const budgetRows = () => db.query<any>(
  `select to_char(month, 'YYYY-MM-DD') as month, total_cents from monthly_budgets where household_id = $1 order by month`, [A.household])
  .then((r) => r.rows);

describe('ensure_month_budget', () => {
  it('first month starts empty', async () => {
    const db2 = await freshDb();
    const B = await asUser(db2, 'user-b', (q) => q(`select public.create_household('B', 'Bo') as id`));
    const id = await asUser(db2, 'user-b', (q) => q(`select public.ensure_month_budget($1, '2026-12-01') as id`, [B[0].id]));
    expect(id[0].id).toEqual(expect.any(String));
    const t = await asUser(db2, 'user-b', (q) => q(`select * from public.month_totals($1, '2026-12-01')`, [B[0].id]));
    expect(t[0]).toMatchObject({ total_cents: 0, spent_cents: 0, assigned_cents: 0, available_cents: 0 });
  });

  it('returns the existing budget without changing it', async () => {
    expect(await ensure('2026-12-01')).toBe(A.budget);
    expect(await budgetRows()).toEqual([{ month: '2026-12-01', total_cents: 300000 }]);
  });

  it('copies the previous month forward and fills skipped months', async () => {
    await ensure('2027-03-15');
    expect(await budgetRows()).toEqual([
      { month: '2026-12-01', total_cents: 300000 },
      { month: '2027-01-01', total_cents: 300000 },
      { month: '2027-02-01', total_cents: 300000 },
      { month: '2027-03-01', total_cents: 300000 },
    ]);
    for (const m of ['2027-01-01', '2027-02-01', '2027-03-01']) expect((await fun(m))!.budgeted_cents).toBe(20000);
  });

  it('copies edits made to the previous month', async () => {
    await a(`update monthly_budgets set total_cents = 250000 where id = $1`, [A.budget]);
    await a(`update category_budgets set amount_cents = 30000 where monthly_budget_id = $1`, [A.budget]);
    await ensure('2027-01-01');
    expect((await totals('2027-01-01')).total_cents).toBe(250000);
    expect((await fun('2027-01-01'))!.budgeted_cents).toBe(30000);
  });

  it('does not create budgets before the first budget month', async () => {
    expect(await ensure('2026-11-01')).toBeNull();
    expect(await budgetRows()).toHaveLength(1);
  });

  it('is safe when both partners open a new month at once', async () => {
    await asUser(db, 'user-b', (q) => q(`select public.join_household($1, 'Bo')`, [A.invite]));
    const [x, y] = await Promise.all([ensure('2027-01-01', 'user-a'), ensure('2027-01-01', 'user-b')]);
    expect(x).toBe(y);
    expect((await budgetRows()).filter((r: any) => r.month === '2027-01-01')).toHaveLength(1);
    const cb = await db.query(`select 1 from category_budgets where monthly_budget_id = $1`, [x]);
    expect(cb.rows).toHaveLength(1);
  });

  it('does not copy archived categories', async () => {
    await a(`update categories set archived_at = now() where id = $1`, [A.category]);
    const id = await ensure('2027-01-01');
    expect((await db.query(`select 1 from category_budgets where monthly_budget_id = $1`, [id])).rows).toHaveLength(0);
  });

  it('rejects non-members with not_member', async () => {
    await expect(ensure('2027-01-01', 'user-x')).rejects.toThrow(/not_member/);
    await expect(as('user-x')(`select * from public.month_summary($1, '2026-12-01')`, [A.household])).rejects.toThrow(/not_member/);
    await expect(as('user-x')(`select * from public.month_totals($1, '2026-12-01')`, [A.household])).rejects.toThrow(/not_member/);
  });
});

describe('carry-over', () => {
  it('shows the current month', async () => {
    expect(await fun('2026-12-01')).toMatchObject({
      name: 'Fun', budgeted_cents: 20000, carried_cents: 0, spent_cents: 1500, available_cents: 20000 });
  });

  it('carries leftovers forward', async () => {
    await spend(13500, '2026-12-20'); // Dec Fun spent 15000 of 20000
    await ensure('2027-01-01');
    expect(await fun('2027-01-01')).toMatchObject({ budgeted_cents: 20000, carried_cents: 5000, spent_cents: 0, available_cents: 25000 });
  });

  it('keeps accumulating across months', async () => {
    await spend(13500, '2026-12-20');
    await ensure('2027-02-01'); // Jan untouched: 20000 more carries
    expect(await fun('2027-02-01')).toMatchObject({ carried_cents: 25000, available_cents: 45000 });
  });

  it('carries overspending as a negative amount', async () => {
    await spend(20500, '2026-12-31'); // Dec Fun spent 22000
    await ensure('2027-01-01');
    expect(await fun('2027-01-01')).toMatchObject({ carried_cents: -2000, available_cents: 18000 });
  });

  it('editing an old expense updates later months', async () => {
    await spend(13500, '2026-12-20');
    await ensure('2027-01-01');
    await a(`update expenses set amount_cents = 1000 where id = $1`, [A.expense]); // Dec spent now 14500
    expect((await fun('2027-01-01'))!.carried_cents).toBe(5500);
  });

  it('ignores spending before the first budget month', async () => {
    await spend(9999, '2026-11-20');
    await ensure('2027-01-01');
    expect((await fun('2027-01-01'))!.carried_cents).toBe(18500);
  });

  it('drops archived categories from summaries', async () => {
    await a(`update categories set archived_at = now() where id = $1`, [A.category]);
    expect(await fun('2026-12-01')).toBeUndefined();
  });

  it('orders categories by sort_order', async () => {
    await a(`insert into categories(household_id, name, color, sort_order) values ($1, 'Rent', '#00f', -1)`, [A.household]);
    const names = (await summary('2026-12-01')).map((r) => r.name);
    expect(names.indexOf('Rent', 0)).toBeLessThan(names.lastIndexOf('Fun'));
    expect(names[0]).toBe('Rent');
  });

  it('totals the month: total plus carry, spent, assigned', async () => {
    await spend(13500, '2026-12-20');
    await ensure('2027-01-01');
    await spend(700, '2027-01-02');
    expect(await totals('2027-01-01')).toEqual({ total_cents: 300000, available_cents: 305000, spent_cents: 700, assigned_cents: 20000 });
  });
});
