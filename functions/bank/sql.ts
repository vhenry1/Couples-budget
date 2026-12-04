import type { Pool } from 'pg';

/** The one database capability the bank logic needs; PGlite in tests, a pg Pool in the function. */
export type Sql = (text: string, params?: unknown[]) => Promise<any[]>;

export const pgSql = (pool: Pool): Sql => async (text, params) => (await pool.query(text, params as any[])).rows;
