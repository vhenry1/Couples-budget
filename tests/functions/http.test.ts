import { randomBytes } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
import { freshDb } from '../db/pglite';
import { seedHousehold, type Seeded } from '../db/seed';
import { createApp } from '../../functions/bank/app';
import type { Sql } from '../../functions/bank/sql';
import { account, fakeTeller } from './fake-teller';
import { tx } from './fixtures';

const key = randomBytes(32).toString('base64');
let db: PGlite;
let sql: Sql;
let A: Seeded;
let B: Seeded;
let t: ReturnType<typeof fakeTeller>;
let app: ReturnType<typeof createApp>;
let triggerOk = true;

const tokens: Record<string, string> = { 'Bearer jwt-a': 'user-a', 'Bearer jwt-b': 'user-b', 'Bearer jwt-lonely': 'user-z' };

beforeEach(async () => {
  db = await freshDb();
  sql = async (q, p) => (await db.query(q, p)).rows as any[];
  A = await seedHousehold(db, 'user-a', 'A');
  B = await seedHousehold(db, 'user-b', 'B');
  t = fakeTeller({
    tok_a: { accounts: [account()], txs: [tx({ id: 'txn_1', date: '2099-01-02' })] },
    tok_b: { accounts: [account({ id: 'acc_b' })], txs: [tx({ id: 'txn_b', account_id: 'acc_b', date: '2099-01-03' })] },
  });
  triggerOk = true;
  app = createApp({
    sql, teller: t.teller, key,
    verify: async (h) => (h && tokens[h] ? { userId: tokens[h] } : null),
    parseTrigger: async () => ({ ok: triggerOk }),
  });
});

const send = (method: string, path: string, auth?: string, body?: unknown) =>
  app.request(path, {
    method,
    headers: { ...(auth ? { Authorization: auth } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
const link = (auth = 'Bearer jwt-a', token = 'tok_a', enrollmentId = 'enr_1') =>
  send('POST', '/links', auth, { accessToken: token, enrollmentId, institutionName: 'Chase' });
const count = async (table: string) => (await sql(`select count(*)::int as n from ${table}`))[0].n;

describe('bank function routes', () => {
  it('rejects requests without a valid token with 401 and changes nothing', async () => {
    for (const [m, p] of [['POST', '/links'], ['POST', '/sync'], ['DELETE', '/links/x']] as const) {
      expect((await send(m, p)).status).toBe(401);
      expect((await send(m, p, 'Bearer forged')).status).toBe(401);
    }
    expect(await count('bank_links')).toBe(0);
    expect(t.calls).toHaveLength(0);
  });

  it('rejects a signed-in user with no household with 403', async () => {
    expect((await link('Bearer jwt-lonely')).status).toBe(403);
  });

  it('POST /links links the enrollment for the caller’s household', async () => {
    const res = await link();
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toEqual({ linkId: expect.any(String), imported: 1 });
    expect((await sql(`select household_id, user_id from bank_links`))[0]).toEqual({ household_id: A.household, user_id: 'user-a' });
  });

  it('POST /links with a missing accessToken is 400', async () => {
    expect((await send('POST', '/links', 'Bearer jwt-a', { enrollmentId: 'enr_1', institutionName: 'Chase' })).status).toBe(400);
    expect((await send('POST', '/links', 'Bearer jwt-a', 'not json')).status).toBe(400);
  });

  it('POST /sync syncs only the caller’s household', async () => {
    await link();
    await link('Bearer jwt-b', 'tok_b', 'enr_b');
    await sql(`delete from imported_transactions`);
    const res = await send('POST', '/sync', 'Bearer jwt-a');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ imported: 1 });
    expect((await sql(`select teller_id from imported_transactions`)).map((r) => r.teller_id)).toEqual(['txn_1']);
  });

  it('DELETE /links/:id of another household is 404', async () => {
    const { linkId } = await (await link()).json();
    expect((await send('DELETE', `/links/${linkId}`, 'Bearer jwt-b')).status).toBe(404);
    expect((await send('DELETE', `/links/not-a-uuid`, 'Bearer jwt-a')).status).toBe(404);
    expect((await send('DELETE', `/links/${linkId}`, 'Bearer jwt-a')).status).toBe(204);
    expect((await sql(`select status from bank_links`))[0].status).toBe('disconnected');
  });

  it('POST /cron without a valid trigger delivery is 401; with one it syncs all links', async () => {
    await link();
    await link('Bearer jwt-b', 'tok_b', 'enr_b');
    await sql(`delete from imported_transactions`);
    triggerOk = false;
    expect((await send('POST', '/cron')).status).toBe(401);
    expect(await count('imported_transactions')).toBe(0);
    triggerOk = true;
    expect((await send('POST', '/cron')).status).toBe(200);
    expect(await count('imported_transactions')).toBe(2);
  });

  it('answers OPTIONS with CORS headers, and 401s carry CORS too', async () => {
    const pre = await app.request('/links', { method: 'OPTIONS', headers: { Origin: 'http://localhost:8081', 'Access-Control-Request-Method': 'POST' } });
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-headers')?.toLowerCase()).toContain('authorization');
    const denied = await app.request('/sync', { method: 'POST', headers: { Origin: 'http://localhost:8081' } });
    expect(denied.status).toBe(401);
    expect(denied.headers.get('access-control-allow-origin')).toBe('*');
  });

  it('never includes the access token in any response body', async () => {
    const bodies = [await (await link()).text(), await (await send('POST', '/sync', 'Bearer jwt-a')).text()];
    for (const b of bodies) expect(b).not.toContain('tok_a');
  });

  it('turns a Teller failure on link into a 502 with a friendly code', async () => {
    t.fail.tok_a = new Error('socket hang up');
    const res = await link();
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'teller_unavailable' });
  });
});
