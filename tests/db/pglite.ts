/**
 * Local stand-in for Neon, used until the real test branch is connected.
 * Emulates what Neon provides: the `authenticated` / `anonymous` roles and
 * `auth.user_id()` reading the JWT `sub` claim, then applies every migration in order.
 */
import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

const MIGRATIONS = join(__dirname, '../../db/migrations');

const NEON_SHIM = `
  create role authenticated nologin;
  create role anonymous nologin;
  create schema auth;
  grant usage on schema auth to authenticated, anonymous;
  grant usage on schema public to authenticated, anonymous;
  -- Worst case for Neon's Data API setup: broad default privileges on new tables.
  alter default privileges in schema public grant all on tables to authenticated, anonymous;
  create function auth.user_id() returns text language sql stable as $$
    select nullif(current_setting('request.jwt.claims', true), '')::json->>'sub'
  $$;
`;

const open: PGlite[] = [];

/** Closes every database created by freshDb (called from tests/db/setup.ts). */
export async function closeAll(): Promise<void> {
  await Promise.all(open.splice(0).map((db) => db.close()));
}

export async function freshDb(): Promise<PGlite> {
  const db = new PGlite();
  open.push(db);
  await db.exec(NEON_SHIM);
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()) {
    const sql = readFileSync(join(MIGRATIONS, file), 'utf8').split('--> statement-breakpoint').join('\n');
    await db.exec(sql);
  }
  return db;
}

/** Run queries as a signed-in user (role `authenticated`, JWT sub = userId), like the Data API does. */
export async function asUser<T>(db: PGlite, userId: string | null, fn: (q: Query) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${userId ? 'authenticated' : 'anonymous'}`);
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [userId ? JSON.stringify({ sub: userId }) : '']);
    return fn(async (text, params) => (await tx.query(text, params)).rows as any[]);
  });
}

export type Query = (text: string, params?: unknown[]) => Promise<any[]>;
