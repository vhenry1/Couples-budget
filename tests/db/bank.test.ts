import type { PGlite } from '@electric-sql/pglite';
import { asUser, freshDb } from './pglite';
import { seedHousehold, type Seeded } from './seed';

// Seed (as the owner role, like the bank function): A's household gets a link owned by user-a,
// one checking account, and imports. Seed expense from seedHousehold: Fun 1500 on 2026-12-03.
let db: PGlite;
let A: Seeded;
let B: Seeded;
let link: string;

beforeEach(async () => {
  db = await freshDb();
  A = await seedHousehold(db, 'user-a', 'A');
  B = await seedHousehold(db, 'user-b', 'B');
  [{ id: link }] = (await db.query<any>(
    `insert into bank_links(household_id, user_id, institution_name, teller_enrollment_id, status)
     values ($1, 'user-a', 'Chase', 'enr_1', 'active') returning id`, [A.household])).rows;
  await db.query(
    `insert into bank_accounts(id, link_id, household_id, name, last_four, type, subtype)
     values ('acc_1', $1, $2, 'Checking', '1234', 'depository', 'checking')`, [link, A.household]);
});

async function addImport(amount = 4210, postedOn = '2026-12-05', tellerId = `txn_${Math.random()}`): Promise<string> {
  const { rows } = await db.query<any>(
    `insert into imported_transactions(household_id, account_id, teller_id, posted_on, amount_cents, description, merchant)
     values ($1, 'acc_1', $2, $3, $4, 'POS PURCHASE TRADER JOES', 'Trader Joe''s') returning id`,
    [A.household, tellerId, postedOn, amount]);
  return rows[0].id;
}

const as = (user: string) => (sql: string, params: unknown[] = []) => asUser(db, user, (q) => q(sql, params));
const accept = (id: string, cat: string, user = 'user-a') =>
  as(user)(`select public.accept_import($1, $2) as id`, [id, cat]).then((r) => r[0].id as string);
const imp = (id: string) => db.query<any>(`select * from imported_transactions where id = $1`, [id]).then((r) => r.rows[0]);

describe('bank tables and RLS', () => {
  it('members read links, accounts and imports; outsiders see none', async () => {
    await addImport();
    for (const t of ['bank_links', 'bank_accounts', 'imported_transactions']) {
      expect(await as('user-a')(`select * from ${t}`)).toHaveLength(1);
      expect(await as('user-b')(`select * from ${t}`)).toHaveLength(0);
    }
  });

  it('authenticated cannot read or write private.bank_tokens', async () => {
    await db.query(`insert into private.bank_tokens(link_id, token_ciphertext) values ($1, 'v1.x.y.z')`, [link]);
    await expect(as('user-a')(`select * from private.bank_tokens`)).rejects.toThrow(/permission denied/);
    await expect(as('user-a')(`insert into private.bank_tokens(link_id, token_ciphertext) values ($1, 'x')`, [link]))
      .rejects.toThrow(/permission denied/);
    await expect(asUser(db, null, (q) => q(`select * from private.bank_tokens`))).rejects.toThrow(/permission denied/);
  });

  it('authenticated cannot insert imports or change their status directly', async () => {
    const id = await addImport();
    await expect(as('user-a')(
      `insert into imported_transactions(household_id, account_id, teller_id, posted_on, amount_cents, description)
       values ($1, 'acc_1', 'txn_x', '2026-12-01', 100, 'x')`, [A.household])).rejects.toThrow(/permission denied/);
    await expect(as('user-a')(`update imported_transactions set status = 'skipped' where id = $1`, [id]))
      .rejects.toThrow(/permission denied/);
    await expect(as('user-a')(`insert into bank_links(household_id, user_id, institution_name, teller_enrollment_id, status)
      values ($1, 'user-a', 'X', 'enr_x', 'active')`, [A.household])).rejects.toThrow(/permission denied/);
  });

  it('members can toggle bank_accounts.include but not rename accounts', async () => {
    await as('user-a')(`update bank_accounts set include = false where id = 'acc_1'`);
    expect((await db.query<any>(`select include from bank_accounts`)).rows[0].include).toBe(false);
    await expect(as('user-a')(`update bank_accounts set name = 'Hacked' where id = 'acc_1'`)).rejects.toThrow(/permission denied/);
    expect(await as('user-b')(`update bank_accounts set include = true where id = 'acc_1' returning id`)).toHaveLength(0);
  });
});

describe('inbox RPCs', () => {
  it('accept_import creates the expense and marks the import accepted', async () => {
    const id = await addImport();
    const expenseId = await accept(id, A.category);
    const [e] = (await db.query<any>(
      `select amount_cents, to_char(spent_on, 'YYYY-MM-DD') as spent_on, note, created_by, category_id from expenses where id = $1`, [expenseId])).rows;
    expect(e).toEqual({ amount_cents: 4210, spent_on: '2026-12-05', note: "Trader Joe's", created_by: 'user-a', category_id: A.category });
    expect(await imp(id)).toMatchObject({ status: 'accepted', expense_id: expenseId, decided_by: 'user-a' });
  });

  it('a second accept of the same import fails with already_decided and creates no second expense', async () => {
    await asUser(db, 'user-b2', (q) => q(`select public.join_household($1, 'Bo')`, [A.invite]));
    const id = await addImport();
    await accept(id, A.category, 'user-a');
    await expect(accept(id, A.category, 'user-b2')).rejects.toThrow(/already_decided/);
    expect((await db.query(`select 1 from expenses where amount_cents = 4210`)).rows).toHaveLength(1);
  });

  it('accept_import rejects a category from another household', async () => {
    const id = await addImport();
    await expect(accept(id, B.category)).rejects.toThrow();
    expect((await imp(id)).status).toBe('new');
  });

  it('match_import links an existing expense without creating one', async () => {
    const id = await addImport(1500, '2026-12-04');
    await as('user-a')(`select public.match_import($1, $2)`, [id, A.expense]);
    expect(await imp(id)).toMatchObject({ status: 'accepted', expense_id: A.expense });
    expect((await db.query(`select 1 from expenses`)).rows).toHaveLength(2); // A's and B's seed expenses only
  });

  it('match_import refuses an expense already linked to another import', async () => {
    const one = await addImport(1500, '2026-12-04');
    const two = await addImport(1500, '2026-12-03');
    await as('user-a')(`select public.match_import($1, $2)`, [one, A.expense]);
    await expect(as('user-a')(`select public.match_import($1, $2)`, [two, A.expense])).rejects.toThrow(/already_linked/);
  });

  it('match_import refuses an expense from another household', async () => {
    const id = await addImport(1500);
    await expect(as('user-a')(`select public.match_import($1, $2)`, [id, B.expense])).rejects.toThrow(/not_found/);
  });

  it('skip then unskip returns the import to new', async () => {
    const id = await addImport();
    await as('user-a')(`select public.skip_import($1)`, [id]);
    expect((await imp(id)).status).toBe('skipped');
    await as('user-a')(`select public.unskip_import($1)`, [id]);
    expect(await imp(id)).toMatchObject({ status: 'new', decided_by: null });
  });

  it('deleting an accepted expense puts the import back to new', async () => {
    const id = await addImport();
    const expenseId = await accept(id, A.category);
    await as('user-a')(`delete from expenses where id = $1`, [expenseId]);
    expect(await imp(id)).toMatchObject({ status: 'new', expense_id: null, decided_by: null });
  });

  it('possible_matches finds same amount within 3 days and ignores 4 days or linked expenses', async () => {
    const near = await addImport(1500, '2026-12-06'); // seed expense 1500 on 12-03: 3 days → match
    const far = await addImport(1500, '2026-12-07'); // 4 days → no
    const rows = await as('user-a')(`select import_id, expense_id from public.possible_matches($1)`, [A.household]);
    expect(rows).toEqual([{ import_id: near, expense_id: A.expense }]);
    await as('user-a')(`select public.match_import($1, $2)`, [near, A.expense]);
    expect(await as('user-a')(`select * from public.possible_matches($1)`, [A.household])).toHaveLength(0);
    void far;
  });

  it('non-members get not_member from every RPC', async () => {
    const id = await addImport();
    const x = as('user-x');
    await expect(x(`select public.accept_import($1, $2)`, [id, A.category])).rejects.toThrow(/not_member/);
    await expect(x(`select public.match_import($1, $2)`, [id, A.expense])).rejects.toThrow(/not_member/);
    await expect(x(`select public.skip_import($1)`, [id])).rejects.toThrow(/not_member/);
    await expect(x(`select public.unskip_import($1)`, [id])).rejects.toThrow(/not_member/);
    await expect(x(`select * from public.possible_matches($1)`, [A.household])).rejects.toThrow(/not_member/);
  });

  it('unknown import id gives not_found', async () => {
    await expect(accept('00000000-0000-0000-0000-000000000000', A.category)).rejects.toThrow(/not_found/);
  });
});
