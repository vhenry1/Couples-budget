import type { PGlite } from '@electric-sql/pglite';
import { asUser, freshDb } from './pglite';
import { seedHousehold } from './seed';

let db: PGlite;
beforeEach(async () => { db = await freshDb(); });

const join = (user: string, code: string, name = 'Partner') =>
  asUser(db, user, (q) => q(`select public.join_household($1, $2) as id`, [code, name]).then((r) => r[0].id));

describe('household setup', () => {
  it('creates a household with the creator as owner', async () => {
    const A = await seedHousehold(db, 'user-a', 'A');
    const members = await asUser(db, 'user-a', (q) => q(`select user_id, role, display_name from household_members`));
    expect(members).toEqual([{ user_id: 'user-a', role: 'owner', display_name: 'A person' }]);
    expect(A.invite).toMatch(/^[A-HJ-NP-Z2-9]{10}$/);
  });

  it('partner joins with a code and both see the same household', async () => {
    const A = await seedHousehold(db, 'user-a', 'A');
    expect(await join('user-b', A.invite, 'Bo')).toBe(A.household);
    for (const user of ['user-a', 'user-b']) {
      const members = await asUser(db, user, (q) => q(`select user_id, role from household_members order by user_id`));
      expect(members).toEqual([{ user_id: 'user-a', role: 'owner' }, { user_id: 'user-b', role: 'member' }]);
      const exp = await asUser(db, user, (q) => q(`select id from expenses`));
      expect(exp).toEqual([{ id: A.expense }]);
    }
  });

  it('accepts a code typed in lowercase with spaces', async () => {
    const A = await seedHousehold(db, 'user-a', 'A');
    expect(await join('user-b', ` ${A.invite.toLowerCase()} `)).toBe(A.household);
  });

  it('rejects an unknown code with invalid_code', async () => {
    await seedHousehold(db, 'user-a', 'A');
    await expect(join('user-b', 'ZZZZZZ')).rejects.toThrow(/invalid_code/);
  });

  it('rejects an expired code with invalid_code', async () => {
    const A = await seedHousehold(db, 'user-a', 'A');
    await db.query(`update household_invites set expires_at = now() - interval '1 minute' where code = $1`, [A.invite]);
    await expect(join('user-b', A.invite)).rejects.toThrow(/invalid_code/);
  });

  it('rejects a used code with invalid_code and changes nothing', async () => {
    const A = await seedHousehold(db, 'user-a', 'A');
    await join('user-b', A.invite);
    await expect(join('user-c', A.invite)).rejects.toThrow(/invalid_code/);
    expect((await db.query(`select 1 from household_members where user_id = 'user-c'`)).rows).toHaveLength(0);
  });

  it('rejects joining when already in a household', async () => {
    const A = await seedHousehold(db, 'user-a', 'A');
    await seedHousehold(db, 'user-b', 'B');
    await expect(join('user-b', A.invite)).rejects.toThrow(/already_in_household/);
    const [inv] = (await db.query<any>(`select used_by from household_invites where code = $1`, [A.invite])).rows;
    expect(inv.used_by).toBeNull();
  });

  it('rejects creating a second household', async () => {
    await seedHousehold(db, 'user-a', 'A');
    await expect(asUser(db, 'user-a', (q) => q(`select public.create_household('Again', 'A')`)))
      .rejects.toThrow(/already_in_household/);
  });

  it('only members can create invites', async () => {
    await expect(asUser(db, 'user-x', (q) => q(`select public.create_invite()`))).rejects.toThrow(/not_member/);
  });

  it('signed-out callers cannot use the household functions', async () => {
    await expect(asUser(db, null, (q) => q(`select public.create_household('x', 'y')`))).rejects.toThrow(/permission denied/);
  });

  it('creates the starter categories with the household', async () => {
    const id = await asUser(db, 'user-n', (q) => q(`select public.create_household('N', 'Nia') as id`).then((r) => r[0].id));
    const cats = await asUser(db, 'user-n', (q) => q(`select name from categories where household_id = $1 order by sort_order`, [id]));
    expect(cats.map((c) => c.name)).toEqual(['Groceries', 'Rent', 'Bills', 'Fun', 'Other']);
  });

  it('keeps only the newest invite code working', async () => {
    const A = await seedHousehold(db, 'user-a', 'A');
    const newer = await asUser(db, 'user-a', (q) => q(`select public.create_invite() as code`).then((r) => r[0].code));
    await expect(join('user-b', A.invite)).rejects.toThrow(/invalid_code/);
    expect(await join('user-b', newer)).toBe(A.household);
  });

  it('accepts a code typed with a dash', async () => {
    const A = await seedHousehold(db, 'user-a', 'A');
    expect(await join('user-b', `${A.invite.slice(0, 5)}-${A.invite.slice(5)}`)).toBe(A.household);
  });

  it('lets only two people into a household', async () => {
    const A = await seedHousehold(db, 'user-a', 'A');
    await join('user-b', A.invite);
    const another = await asUser(db, 'user-a', (q) => q(`select public.create_invite() as code`).then((r) => r[0].code));
    await expect(join('user-c', another)).rejects.toThrow(/household_full/);
  });
});
