import { randomBytes } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
import { freshDb } from '../db/pglite';
import { seedHousehold, type Seeded } from '../db/seed';
import { decryptToken } from '../../functions/bank/crypto';
import type { Sql } from '../../functions/bank/sql';
import { disconnectLink, linkEnrollment, syncAll, syncLink } from '../../functions/bank/sync';
import { TellerError } from '../../functions/bank/teller';
import { account, fakeTeller } from './fake-teller';
import { tx } from './fixtures';

const key = randomBytes(32).toString('base64');
const today = new Date('2026-12-10T15:00:00Z');
let db: PGlite;
let sql: Sql;
let A: Seeded;
let B: Seeded;

beforeEach(async () => {
  db = await freshDb();
  sql = async (t, p) => (await db.query(t, p)).rows as any[];
  A = await seedHousehold(db, 'user-a', 'A');
  B = await seedHousehold(db, 'user-b', 'B');
});

const enrollment = (o: Partial<{ householdId: string; userId: string; accessToken: string; enrollmentId: string }> = {}) => ({
  householdId: A.household, userId: 'user-a', accessToken: 'tok_a', enrollmentId: 'enr_1', institutionName: 'Chase', ...o,
});
const imports = () => sql(`select teller_id, amount_cents, to_char(posted_on, 'YYYY-MM-DD') as posted_on, status from imported_transactions order by teller_id`);

function bank() {
  return fakeTeller({
    tok_a: {
      accounts: [account(), account({ id: 'acc_2', name: 'Visa', last_four: '9999', type: 'credit', subtype: 'credit_card' }),
        account({ id: 'acc_closed', status: 'closed' })],
      txs: [
        tx({ id: 'txn_dec', amount: '-42.10', date: '2026-12-05' }),
        tx({ id: 'txn_nov', amount: '-10.00', date: '2026-11-28' }),
        tx({ id: 'txn_pay', amount: '2500.00', date: '2026-12-01', category: 'income' }),
        tx({ id: 'txn_bad', amount: 'garbage', date: '2026-12-06' }),
        tx({ id: 'txn_card', account_id: 'acc_2', amount: '18.00', date: '2026-12-07' }),
      ],
    },
    tok_b: { accounts: [account({ id: 'acc_b', enrollment_id: 'enr_b' })], txs: [tx({ id: 'txn_b', account_id: 'acc_b', date: '2026-12-08' })] },
  });
}

describe('bank sync', () => {
  it('linkEnrollment stores an encrypted token, accounts and this month’s purchases', async () => {
    const t = bank();
    const res = await linkEnrollment(sql, t.teller, key, enrollment(), today);
    expect(res.imported).toBe(2);
    expect(await imports()).toEqual([
      { teller_id: 'txn_card', amount_cents: 1800, posted_on: '2026-12-07', status: 'new' },
      { teller_id: 'txn_dec', amount_cents: 4210, posted_on: '2026-12-05', status: 'new' },
    ]);
    expect(t.calls.filter((c) => c.op === 'transactions').map((c) => c.startDate)).toEqual(['2026-12-01', '2026-12-01']);
    const [tokenRow] = await sql(`select token_ciphertext from private.bank_tokens where link_id = $1`, [res.linkId]);
    expect(tokenRow.token_ciphertext).not.toContain('tok_a');
    expect(decryptToken(tokenRow.token_ciphertext, key)).toBe('tok_a');
    expect((await sql(`select id from bank_accounts order by id`)).map((r) => r.id)).toEqual(['acc_1', 'acc_2']);
    const [link] = await sql(`select status, user_id, institution_name, last_synced_at, last_error from bank_links`);
    expect(link).toMatchObject({ status: 'active', user_id: 'user-a', institution_name: 'Chase', last_error: null });
    expect(link.last_synced_at).not.toBeNull();
  });

  it('syncing twice imports nothing new', async () => {
    const t = bank();
    const { linkId } = await linkEnrollment(sql, t.teller, key, enrollment(), today);
    expect((await syncLink(sql, t.teller, key, linkId, today)).imported).toBe(0);
    expect(await imports()).toHaveLength(2);
  });

  it('later syncs start 7 days before last_synced_at', async () => {
    const t = bank();
    const { linkId } = await linkEnrollment(sql, t.teller, key, enrollment(), today);
    await sql(`update bank_links set last_synced_at = '2026-12-09T10:00:00Z' where id = $1`, [linkId]);
    t.calls.length = 0;
    await syncLink(sql, t.teller, key, linkId, today);
    expect(t.calls.filter((c) => c.op === 'transactions').map((c) => c.startDate)).toEqual(['2026-12-02', '2026-12-02']);
  });

  it('never reaches back before the month the bank was linked', async () => {
    const t = bank();
    const { linkId } = await linkEnrollment(sql, t.teller, key, enrollment(), today);
    await sql(`update bank_links set created_at = '2026-12-01T12:00:00Z', last_synced_at = '2026-12-03T10:00:00Z' where id = $1`, [linkId]);
    t.calls.length = 0;
    await syncLink(sql, t.teller, key, linkId, today);
    expect(t.calls.filter((c) => c.op === 'transactions').map((c) => c.startDate)).toEqual(['2026-12-01', '2026-12-01']);
    expect((await imports()).map((r) => r.teller_id)).not.toContain('txn_nov');
  });

  it('skips accounts with include = false', async () => {
    const t = bank();
    const { linkId } = await linkEnrollment(sql, t.teller, key, enrollment(), today);
    await sql(`update bank_accounts set include = false where id = 'acc_2'`);
    t.calls.length = 0;
    await syncLink(sql, t.teller, key, linkId, today);
    expect(t.calls.filter((c) => c.op === 'transactions').map((c) => c.accountId)).toEqual(['acc_1']);
  });

  it('marks the link disconnected with a readable error when Teller says enrollment.disconnected, and syncAll still syncs the others', async () => {
    const t = bank();
    const a = await linkEnrollment(sql, t.teller, key, enrollment(), today);
    await linkEnrollment(sql, t.teller, key, enrollment({ householdId: B.household, userId: 'user-b', accessToken: 'tok_b', enrollmentId: 'enr_b' }), today);
    await sql(`delete from imported_transactions`);
    t.fail.tok_a = new TellerError(404, 'enrollment.disconnected.credentials_invalid', 'Credentials invalid');
    await syncAll(sql, t.teller, key, today);
    const [link] = await sql(`select status, last_error from bank_links where id = $1`, [a.linkId]);
    expect(link).toEqual({ status: 'disconnected', last_error: 'Your bank needs you to sign in again.' });
    expect((await imports()).map((r) => r.teller_id)).toEqual(['txn_b']);
  });

  it('re-linking the same enrollment reactivates it and keeps include settings', async () => {
    const t = bank();
    const { linkId } = await linkEnrollment(sql, t.teller, key, enrollment(), today);
    await sql(`update bank_links set status = 'disconnected', last_error = 'x' where id = $1`, [linkId]);
    await sql(`update bank_accounts set include = false where id = 'acc_2'`);
    const again = await linkEnrollment(sql, t.teller, key, enrollment(), today);
    expect(again.linkId).toBe(linkId);
    expect((await sql(`select status, last_error from bank_links`))[0]).toEqual({ status: 'active', last_error: null });
    expect((await sql(`select include from bank_accounts where id = 'acc_2'`))[0].include).toBe(false);
  });

  it('keeps the link when the first sync fails for a passing reason', async () => {
    const t = bank();
    const real = t.teller.listTransactions;
    t.teller.listTransactions = async () => { throw new Error('socket hang up'); };
    const res = await linkEnrollment(sql, t.teller, key, enrollment(), today);
    expect(res.imported).toBe(0);
    expect((await sql(`select status, last_error from bank_links`))[0]).toEqual({ status: 'active', last_error: "Couldn't reach your bank. Try again in a bit." });
    t.teller.listTransactions = real;
    expect((await syncLink(sql, t.teller, key, res.linkId, today)).imported).toBe(2);
  });

  it('refuses to move an enrollment to another household', async () => {
    const t = bank();
    await linkEnrollment(sql, t.teller, key, enrollment(), today);
    await expect(linkEnrollment(sql, t.teller, key, enrollment({ householdId: B.household, userId: 'user-b' }), today))
      .rejects.toThrow(/enrollment_belongs_elsewhere/);
  });

  it('disconnectLink refuses a link from another household', async () => {
    const t = bank();
    const { linkId } = await linkEnrollment(sql, t.teller, key, enrollment(), today);
    expect(await disconnectLink(sql, t.teller, key, B.household, linkId)).toBe(false);
    expect(t.calls.some((c) => c.op === 'disconnect')).toBe(false);
    expect((await sql(`select status from bank_links`))[0].status).toBe('active');
  });

  it('disconnectLink removes the token and keeps the imports', async () => {
    const t = bank();
    const { linkId } = await linkEnrollment(sql, t.teller, key, enrollment(), today);
    expect(await disconnectLink(sql, t.teller, key, A.household, linkId)).toBe(true);
    expect(t.calls.filter((c) => c.op === 'disconnect').map((c) => c.token)).toEqual(['tok_a']);
    expect(await sql(`select * from private.bank_tokens`)).toHaveLength(0);
    expect((await sql(`select status from bank_links`))[0].status).toBe('removed');
    expect(await imports()).toHaveLength(2);
    expect((await syncAll(sql, t.teller, key, today)).imported).toBe(0);
  });

  it('disconnectLink still finishes if Teller already dropped the enrollment', async () => {
    const t = bank();
    const { linkId } = await linkEnrollment(sql, t.teller, key, enrollment(), today);
    t.fail.tok_a = new TellerError(404, 'enrollment.disconnected', 'gone');
    expect(await disconnectLink(sql, t.teller, key, A.household, linkId)).toBe(true);
    expect(await sql(`select * from private.bank_tokens`)).toHaveLength(0);
  });
});
