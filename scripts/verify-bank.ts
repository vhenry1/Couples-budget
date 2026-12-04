/**
 * Live check of bank import against the deployed `bank` function and Teller *sandbox*.
 *   1. `npm run teller:sandbox` → put TELLER_SANDBOX_TOKEN in .env.local
 *   2. `neon deploy --env .env.local` (TELLER_ENV=sandbox)
 *   3. `npm run verify:bank`
 * Creates throwaway users and a household, then deletes them.
 */
import { createClient } from '@neondatabase/neon-js';
import { functionBaseUrl } from '@neon/env';
import assert from 'node:assert/strict';
import { config } from 'dotenv';
import pg from 'pg';
import { createAuth, type KeyValueStore } from '../src/lib/auth';
import { OUTFLOW_SIGN, signCheck } from '../functions/bank/normalize';

config({ path: ['.env.local', '.env'], quiet: true });
const { NEON_AUTH_BASE_URL, NEON_DATA_API_URL, TELLER_SANDBOX_TOKEN } = process.env;
const ownerUrl = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
let fnUrl = process.env.BANK_FUNCTION_URL;
try { fnUrl ??= functionBaseUrl('bank'); } catch { /* reported below */ }
const missing = Object.entries({ NEON_AUTH_BASE_URL, NEON_DATA_API_URL, DATABASE_URL: ownerUrl, TELLER_SANDBOX_TOKEN, BANK_FUNCTION_URL: fnUrl })
  .filter(([, v]) => !v).map(([k]) => k);
if (missing.length) {
  console.error(`Missing ${missing.join(', ')} — see README "Bank import".`);
  process.exit(1);
}

const run = Date.now().toString(36);
const emails: string[] = [];
const ok = (m: string) => console.log(`  ✓ ${m}`);
const memory = (): KeyValueStore => {
  const m = new Map<string, string>();
  return { getItemAsync: async (k) => m.get(k) ?? null, setItemAsync: async (k, v) => void m.set(k, v), deleteItemAsync: async (k) => void m.delete(k) };
};

async function user(tag: string, name: string) {
  const email = `verify+${run}-${tag}@example.com`;
  emails.push(email);
  const auth = createAuth(NEON_AUTH_BASE_URL!, { store: memory() });
  const u = await auth.signUp(email, `Verify-${run}-pw!`, name);
  const db = createClient({ dataApi: { url: NEON_DATA_API_URL!, getToken: auth.getJwt } });
  const fn = async (method: string, path: string, body?: unknown) =>
    fetch(`${fnUrl}${path}`, {
      method, body: body ? JSON.stringify(body) : undefined,
      headers: { Authorization: `Bearer ${await auth.getJwt()}`, 'Content-Type': 'application/json' },
    });
  return { auth, db, fn, id: u.id };
}

const rpc = async (db: any, name: string, args?: object) => {
  const { data, error } = await db.rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message}`);
  return data;
};

async function teller(path: string) {
  const res = await fetch(`https://api.teller.io${path}`, {
    headers: { Authorization: `Basic ${Buffer.from(`${TELLER_SANDBOX_TOKEN}:`).toString('base64')}` },
  });
  if (!res.ok) throw new Error(`Teller ${path}: ${res.status} ${await res.text()}`);
  return res.json() as Promise<any>;
}

async function main() {
  const owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  let household: string | undefined;
  try {
    console.log('Teller sandbox (raw data, to confirm which sign means "money out")');
    const accounts = await teller('/accounts');
    assert.ok(accounts.length > 0, 'sandbox token has no accounts');
    const enrollmentId = accounts[0].enrollment_id;
    const institutionName = accounts[0].institution.name;
    let purchases = 0;
    for (const a of accounts) {
      const txs = await teller(`/accounts/${a.id}/transactions?count=50`);
      console.log(`  ${a.type}/${a.subtype} ${a.name}:`);
      for (const t of txs.slice(0, 5)) {
        console.log(`    ${t.date}  ${String(t.amount).padStart(9)}  ${t.type.padEnd(14)} ${String(t.details?.category).padEnd(13)} ${t.status.padEnd(8)} ${t.description}`);
      }
      const check = signCheck(txs, a);
      purchases += check.purchases;
      assert.equal(check.incomeAsSpending, 0,
        `${a.type} account: ${check.incomeAsSpending} income transaction(s) would count as spending — OUTFLOW_SIGN.${a.type} (${OUTFLOW_SIGN[a.type as 'depository' | 'credit']}) looks wrong`);
    }
    assert.ok(purchases > 0, 'no sandbox transaction was recognized as a purchase — check OUTFLOW_SIGN and SKIP_TYPES in functions/bank/normalize.ts');
    ok(`sign check: ${purchases} purchase(s) recognized, no income counted as spending`);

    console.log('Bank function');
    const A = await user('a', 'Ana');
    household = await rpc(A.db, 'create_household', { p_name: `Verify bank ${run}`, p_display_name: 'Ana' });
    const B = await user('b', 'Bo');
    await rpc(B.db, 'join_household', { p_code: await rpc(A.db, 'create_invite'), p_display_name: 'Bo' });
    const C = await user('c', 'Cy');
    ok('two partners paired, plus an outsider');

    assert.equal((await fetch(`${fnUrl}/sync`, { method: 'POST' })).status, 401);
    assert.equal((await C.fn('POST', '/sync')).status, 403);
    ok('the function rejects missing tokens (401) and people with no household (403)');

    const linked = await A.fn('POST', '/links', { accessToken: TELLER_SANDBOX_TOKEN, enrollmentId, institutionName });
    assert.equal(linked.status, 201, await linked.clone().text());
    const { linkId, imported } = await linked.json();
    ok(`linked ${institutionName}; first sync imported ${imported} purchase(s) from this month`);
    assert.equal((await (await A.fn('POST', '/sync')).json()).imported, 0);
    ok('syncing again imports nothing new');
    const [{ token_ciphertext }] = (await owner.query(`select token_ciphertext from private.bank_tokens where link_id = $1`, [linkId])).rows;
    assert.ok(!token_ciphertext.includes(TELLER_SANDBOX_TOKEN!));
    ok('the stored token is encrypted');

    const inbox = (await B.db.from('imported_transactions').select('id, amount_cents, posted_on').eq('status', 'new')).data!;
    assert.equal(inbox.length, imported);
    ok(`the partner sees the same ${inbox.length} purchase(s) in the shared inbox`);
    assert.equal((await C.db.from('imported_transactions').select('id')).data!.length, 0);
    ok('the outsider sees none');

    if (inbox.length) {
      const groceries = (await A.db.from('categories').select('id').eq('name', 'Groceries').single()).data!.id;
      const first = inbox[0];
      const expenseId = await rpc(B.db, 'accept_import', { p_id: first.id, p_category: groceries });
      const exp = (await A.db.from('expenses').select('amount_cents, spent_on').eq('id', expenseId).single()).data!;
      assert.equal(Number(exp.amount_cents), Number(first.amount_cents));
      ok(`accepting turned $${(Number(first.amount_cents) / 100).toFixed(2)} into a Groceries expense`);
      await assert.rejects(rpc(A.db, 'accept_import', { p_id: first.id, p_category: groceries }), /already_decided/);
      ok('a second accept is refused');
      if (inbox[1]) {
        await rpc(A.db, 'skip_import', { p_id: inbox[1].id });
        ok('skipping works');
      }
    } else {
      console.log('  ! no sandbox purchases this month, so accept/skip were not exercised');
    }

    assert.equal((await B.fn('DELETE', `/links/${linkId}`)).status, 204);
    const { rows } = await owner.query(`select status from bank_links where id = $1`, [linkId]);
    assert.equal(rows[0].status, 'removed');
    assert.equal((await owner.query(`select 1 from private.bank_tokens where link_id = $1`, [linkId])).rowCount, 0);
    ok('disconnect revokes Teller access and deletes the token');

    console.log('\nBank import checks passed.');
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
