import type { PGlite } from '@electric-sql/pglite';
import { asUser, freshDb } from './pglite';
import { seedHousehold, type Seeded } from './seed';

const TABLES = ['households', 'household_members', 'household_invites', 'categories', 'monthly_budgets', 'category_budgets', 'expenses'];

let db: PGlite;
let A: Seeded;
let B: Seeded;

beforeAll(async () => {
  db = await freshDb();
  A = await seedHousehold(db, 'user-a', 'A');
  B = await seedHousehold(db, 'user-b', 'B');
});

const belongsToA = (r: any) =>
  r.household_id === A.household || r.id === A.household || r.monthly_budget_id === A.budget;

describe('row-level security', () => {
  it.each(TABLES)('B cannot see any of A\'s rows in %s', async (table) => {
    const rows = await asUser(db, 'user-b', (q) => q(`select * from ${table}`));
    expect(rows.length).toBeGreaterThan(0); // B does see its own rows
    expect(rows.filter(belongsToA)).toHaveLength(0);
  });

  it.each(TABLES)('anonymous callers cannot read %s', async (table) => {
    await expect(asUser(db, null, (q) => q(`select * from ${table}`))).rejects.toThrow(/permission denied/);
  });

  it('rejects writes into another household', async () => {
    await expect(asUser(db, 'user-b', (q) => q(
      `insert into expenses(household_id, category_id, amount_cents, spent_on) values ($1, $2, 100, '2026-12-03')`,
      [A.household, A.category]))).rejects.toThrow();
  });

  it('rejects an expense that uses another household\'s category', async () => {
    await expect(asUser(db, 'user-b', (q) => q(
      `insert into expenses(household_id, category_id, amount_cents, spent_on) values ($1, $2, 100, '2026-12-03')`,
      [B.household, A.category]))).rejects.toThrow();
  });

  it('rejects an expense recorded as someone else', async () => {
    await expect(asUser(db, 'user-b', (q) => q(
      `insert into expenses(household_id, category_id, amount_cents, spent_on, created_by) values ($1, $2, 100, '2026-12-03', 'user-a')`,
      [B.household, B.category]))).rejects.toThrow(/row-level security/);
  });

  it('cannot update or delete another household\'s rows', async () => {
    await asUser(db, 'user-b', async (q) => {
      expect(await q(`update categories set name = 'hacked' where id = $1 returning id`, [A.category])).toHaveLength(0);
      expect(await q(`delete from expenses where id = $1 returning id`, [A.expense])).toHaveLength(0);
    });
    const [cat] = (await db.query<any>(`select name from categories where id = $1`, [A.category])).rows;
    expect(cat.name).toBe('Fun');
    expect((await db.query(`select 1 from expenses where id = $1`, [A.expense])).rows).toHaveLength(1);
  });

  it('cannot move an own row into another household', async () => {
    await expect(asUser(db, 'user-b', (q) => q(
      `update categories set household_id = $1 where id = $2`, [A.household, B.category]))).rejects.toThrow();
  });

  it('rejects a category budget in another household\'s month', async () => {
    await expect(asUser(db, 'user-b', (q) => q(
      `insert into category_budgets(monthly_budget_id, category_id, amount_cents) values ($1, $2, 1)`,
      [A.budget, B.category]))).rejects.toThrow();
  });

  it('rejects a category budget pointing at another household\'s category', async () => {
    await expect(asUser(db, 'user-b', (q) => q(
      `insert into monthly_budgets(household_id, month) values ($1, '2027-01-01') returning id`, [B.household])
      .then(([{ id }]) => q(`insert into category_budgets(monthly_budget_id, category_id, amount_cents) values ($1, $2, 1)`, [id, A.category]))))
      .rejects.toThrow();
  });

  it('cannot create households or memberships directly', async () => {
    await expect(asUser(db, 'user-c', (q) => q(`insert into households(name, created_by) values ('x', 'user-c')`)))
      .rejects.toThrow(/permission denied/);
    await expect(asUser(db, 'user-c', (q) => q(
      `insert into household_members(household_id, user_id, display_name, role) values ($1, 'user-c', 'C', 'member')`, [A.household])))
      .rejects.toThrow(/permission denied/);
  });

  it('nobody can rewrite who logged an expense or move it, even with broad table grants', async () => {
    await expect(asUser(db, 'user-a', (q) => q(`update expenses set created_by = 'user-z' where id = $1`, [A.expense])))
      .rejects.toThrow();
    await expect(asUser(db, 'user-a', (q) => q(`update expenses set household_id = $1 where id = $2`, [B.household, A.expense])))
      .rejects.toThrow();
  });
});
