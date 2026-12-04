import { freshDb } from './pglite';

describe('schema', () => {
  it('creates every table', async () => {
    const db = await freshDb();
    const { rows } = await db.query<{ table_name: string }>(
      `select table_name from information_schema.tables where table_schema = 'public' order by 1`);
    expect(rows.map((r) => r.table_name)).toEqual([
      'bank_accounts', 'bank_links', 'categories', 'category_budgets', 'expenses', 'household_invites', 'household_members',
      'households', 'imported_transactions', 'monthly_budgets',
    ]);
  });

  it('refuses an expense whose category belongs to another household', async () => {
    const db = await freshDb();
    const [{ id: a }] = (await db.query<{ id: string }>(`insert into households(name, created_by) values ('A','u1') returning id`)).rows;
    const [{ id: b }] = (await db.query<{ id: string }>(`insert into households(name, created_by) values ('B','u2') returning id`)).rows;
    const [{ id: cat }] = (await db.query<{ id: string }>(`insert into categories(household_id, name, color) values ($1,'Fun','#f0f') returning id`, [a])).rows;
    await expect(db.query(
      `insert into expenses(household_id, category_id, amount_cents, spent_on, created_by) values ($1,$2,100,'2026-12-03','u2')`, [b, cat],
    )).rejects.toThrow(/expenses_category_same_household/);
  });

  it('allows only one household per user', async () => {
    const db = await freshDb();
    const [{ id: a }] = (await db.query<{ id: string }>(`insert into households(name, created_by) values ('A','u1') returning id`)).rows;
    const [{ id: b }] = (await db.query<{ id: string }>(`insert into households(name, created_by) values ('B','u1') returning id`)).rows;
    await db.query(`insert into household_members(household_id, user_id, display_name, role) values ($1,'u1','J','owner')`, [a]);
    await expect(db.query(`insert into household_members(household_id, user_id, display_name, role) values ($1,'u1','J','owner')`, [b]))
      .rejects.toThrow(/one_household_per_user/);
  });
});
