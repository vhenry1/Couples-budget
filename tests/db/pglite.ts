/**
 * Local stand-in for Neon, used until the real test branch is connected.
 * Emulates what Neon provides: the `authenticated` / `anonymous` roles and
 * `auth.user_id()` reading the JWT `sub` claim, then applies every migration in order.
 */
import type { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

const MIGRATIONS = join(__dirname, '../../db/migrations');

const NEON_SHIM = `
  create role authenticated nologin;
  create role anonymous nologin;
  create schema auth;
  grant usage on schema auth to authenticated, anonymous;
  grant usage on schema public to authenticated, anonymous;
  create function auth.user_id() returns text language sql stable as $$
    select nullif(current_setting('request.jwt.claims', true), '')::json->>'sub'
  $$;
`;

export async function freshDb(): Promise<PGlite> {
  // PGlite is ESM-only; load it with a real dynamic import (needs --experimental-vm-modules).
  const { PGlite: Ctor } = await (new Function('m', 'return import(m)') as (m: string) => Promise<typeof import('@electric-sql/pglite')>)('@electric-sql/pglite');
  const db = new Ctor();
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
