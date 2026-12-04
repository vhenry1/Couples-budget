/**
 * End-to-end check against the real Neon branch in .env.local: Managed Better Auth + Data API + RLS.
 * Uses the app's own auth module and the same RPCs and tables the app calls.
 * Creates three throwaway users and one household, then deletes them.
 *
 *   npm run verify:neon
 */
import { createClient } from '@neondatabase/neon-js';
import assert from 'node:assert/strict';
import { config } from 'dotenv';
import pg from 'pg';
import { createAuth, type KeyValueStore } from '../src/lib/auth';

config({ path: ['.env.local', '.env'], quiet: true });
const { NEON_AUTH_BASE_URL, NEON_DATA_API_URL } = process.env;
const ownerUrl = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!NEON_AUTH_BASE_URL || !NEON_DATA_API_URL || !ownerUrl) {
  console.error('Missing NEON_AUTH_BASE_URL, NEON_DATA_API_URL or DATABASE_URL — run `neon deploy` first.');
  process.exit(1);
}

const run = Date.now().toString(36);
const emails: string[] = [];
const ok = (msg: string) => console.log(`  ✓ ${msg}`);

function memoryStore(): KeyValueStore {
  const m = new Map<string, string>();
  return {
    getItemAsync: async (k) => m.get(k) ?? null,
    setItemAsync: async (k, v) => void m.set(k, v),
    deleteItemAsync: async (k) => void m.delete(k),
  };
}

async function user(tag: string, name: string) {
  const email = `verify+${run}-${tag}@example.com`;
  emails.push(email);
  const auth = createAuth(NEON_AUTH_BASE_URL!, { store: memoryStore() });
  const u = await auth.signUp(email, `Verify-${run}-pw!`, name);
  const db = createClient({ dataApi: { url: NEON_DATA_API_URL!, getToken: auth.getJwt } });
  return { auth, db, id: u.id, email };
}

const rpc = async (db: any, fn: string, args?: object) => {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data;
};

async function main() {
  const owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  let household: string | undefined;
  try {
    console.log('Auth (Managed Better Auth)');
    const A = await user('a', 'Ana');
    ok(`signed up ${A.email}`);
    assert.equal((await A.auth.getSession())?.email, A.email);
    ok('session restored from the stored cookie');
    const jwt = await A.auth.getJwt();
    assert.ok(jwt && jwt.split('.').length === 3);
    ok('got a JWT for the Data API');

    console.log('Data API + Postgres (RLS)');
    household = await rpc(A.db, 'create_household', { p_name: `Verify ${run}`, p_display_name: 'Ana' });
    ok(`create_household → ${household}`);
    const cats = (await A.db.from('categories').select('id, name').order('sort_order')).data!;
    assert.deepEqual(cats.map((c: any) => c.name), ['Groceries', 'Rent', 'Bills', 'Fun', 'Other']);
    ok('starter categories created');
    const code: string = await rpc(A.db, 'create_invite');
    assert.match(code, /^[A-HJ-NP-Z2-9]{10}$/);
    ok('invite code created');

    const B = await user('b', 'Bo');
    assert.equal(await rpc(B.db, 'join_household', { p_code: code, p_display_name: 'Bo' }), household);
    ok('partner joined with the code');

    const month = new Date().toISOString().slice(0, 7) + '-01';
    const budgetId = await rpc(A.db, 'ensure_month_budget', { p_household: household, p_month: month });
    const fun = cats.find((c: any) => c.name === 'Fun')!.id;
    assert.equal((await A.db.from('monthly_budgets').update({ total_cents: 300000 }).eq('id', budgetId)).error, null);
    assert.equal((await A.db.from('category_budgets').upsert(
      [{ monthly_budget_id: budgetId, category_id: fun, amount_cents: 20000 }], { onConflict: 'monthly_budget_id,category_id' })).error, null);
    ok('set this month\'s budget (total $3,000, Fun $200)');

    const ins = await B.db.from('expenses').insert({ household_id: household, category_id: fun, amount_cents: 1500, spent_on: month });
    assert.equal(ins.error, null, ins.error?.message);
    ok('partner logged a $15.00 Fun expense');
    const seen = (await A.db.from('expenses').select('amount_cents, created_by')).data!;
    assert.deepEqual(seen.map((e: any) => [Number(e.amount_cents), e.created_by]), [[1500, B.id]]);
    ok('owner sees it, attributed to the partner');
    const line = (await rpc(A.db, 'month_summary', { p_household: household, p_month: month })).find((l: any) => l.category_id === fun);
    assert.equal(Number(line.spent_cents), 1500);
    assert.equal(Number(line.available_cents), 20000);
    ok('month_summary: Fun $15.00 spent of $200.00');

    const C = await user('c', 'Cy');
    assert.equal((await C.db.from('expenses').select('id')).data!.length, 0);
    assert.notEqual((await C.db.from('expenses').insert(
      { household_id: household, category_id: fun, amount_cents: 100, spent_on: month })).error, null);
    await assert.rejects(rpc(C.db, 'join_household', { p_code: code, p_display_name: 'Cy' }), /invalid_code|household_full/);
    ok('an outsider sees nothing, can\'t write, can\'t reuse the code');
    const anon = createClient({ dataApi: { url: NEON_DATA_API_URL!, getToken: async () => null } });
    const anonRead = await anon.from('expenses').select('id');
    assert.ok(anonRead.error || anonRead.data!.length === 0);
    ok('signed-out requests get no data');
    const spoof = await B.db.from('expenses').update({ created_by: A.id } as any).eq('household_id', household);
    assert.notEqual(spoof.error, null);
    ok('nobody can rewrite who logged an expense');

    await B.auth.signOut();
    assert.equal(await B.auth.getSession(), null);
    assert.equal(await B.auth.getJwt(), null);
    ok('sign-out clears the session');

    console.log('\nAll Neon checks passed.');
  } finally {
    if (household) await owner.query('delete from households where id = $1', [household]);
    const t = await owner.query(`select to_regclass('neon_auth."user"') as t`);
    if (t.rows[0].t) await owner.query(`delete from neon_auth."user" where email = any($1)`, [emails]);
    await owner.end();
  }
}

main().catch((e) => {
  console.error(`\n  ✗ ${e.message}`);
  process.exit(1);
});
