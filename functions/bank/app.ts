/** HTTP routes for the bank function. Dependencies are injected so tests can run without Neon or Teller. */
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { Sql } from './sql';
import { disconnectLink, linkEnrollment, syncAll, syncHousehold } from './sync';
import type { Teller } from './teller';

export type Deps = {
  sql: Sql;
  teller: Teller;
  key: string;
  verify: (authHeader: string | null) => Promise<{ userId: string } | null>;
  parseTrigger: (req: Request) => Promise<{ ok: boolean }>;
};

type Vars = { userId: string; householdId: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createApp(deps: Deps) {
  const app = new Hono<{ Variables: Vars }>();
  // A native app sends no Origin; '*' is fine because every route authenticates with a bearer token.
  app.use('*', cors({ origin: '*', allowHeaders: ['Authorization', 'Content-Type'], allowMethods: ['GET', 'POST', 'DELETE', 'OPTIONS'] }));

  app.post('/cron', async (c) => {
    if (!(await deps.parseTrigger(c.req.raw)).ok) return c.json({ error: 'unauthorized' }, 401);
    return c.json(await syncAll(deps.sql, deps.teller, deps.key));
  });

  const authed = new Hono<{ Variables: Vars }>();
  authed.use('*', async (c, next) => {
    const caller = await deps.verify(c.req.header('authorization') ?? null).catch(() => null);
    if (!caller) return c.json({ error: 'unauthorized' }, 401);
    const [m] = await deps.sql(`select household_id from household_members where user_id = $1`, [caller.userId]);
    if (!m) return c.json({ error: 'no_household' }, 403);
    c.set('userId', caller.userId);
    c.set('householdId', m.household_id);
    await next();
  });

  authed.post('/links', async (c) => {
    const body = await c.req.json().catch(() => null);
    const ok = (v: unknown) => typeof v === 'string' && v.length > 0 && v.length < 500;
    if (!body || !ok(body.accessToken) || !ok(body.enrollmentId) || !ok(body.institutionName)) {
      return c.json({ error: 'bad_request' }, 400);
    }
    try {
      const res = await linkEnrollment(deps.sql, deps.teller, deps.key, {
        householdId: c.get('householdId'), userId: c.get('userId'),
        accessToken: body.accessToken, enrollmentId: body.enrollmentId, institutionName: body.institutionName,
      });
      return c.json(res, 201);
    } catch (e) {
      if (e instanceof Error && e.message === 'enrollment_belongs_elsewhere') return c.json({ error: e.message }, 409);
      return c.json({ error: 'teller_unavailable' }, 502);
    }
  });

  authed.post('/sync', async (c) => c.json(await syncHousehold(deps.sql, deps.teller, deps.key, c.get('householdId'))));

  authed.delete('/links/:id', async (c) => {
    const id = c.req.param('id');
    if (!UUID.test(id)) return c.json({ error: 'not_found' }, 404);
    try {
      const done = await disconnectLink(deps.sql, deps.teller, deps.key, c.get('householdId'), id);
      return done ? c.body(null, 204) : c.json({ error: 'not_found' }, 404);
    } catch {
      return c.json({ error: 'teller_unavailable' }, 502);
    }
  });

  app.route('/', authed);
  return app;
}
