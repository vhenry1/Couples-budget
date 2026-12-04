/** Neon Function entry: wires real Postgres, Teller and Neon Auth into the bank routes. */
import { attachDatabasePool } from '@neon/functions';
import { parseTriggerDelivery } from '@neon/functions/triggers';
import { Pool } from 'pg';
import { createApp } from './app';
import { createVerifier } from './auth';
import { pgSql } from './sql';
import { createTeller, type TellerEnv } from './teller';

const env = (name: string) => {
  const v = process.env[name];
  if (!v) throw new Error(`Missing ${name}`);
  return v;
};

const pool = new Pool({ connectionString: env('DATABASE_URL'), max: 5 });
attachDatabasePool(pool);

export default createApp({
  sql: pgSql(pool),
  teller: createTeller({
    env: env('TELLER_ENV') as TellerEnv,
    cert: process.env.TELLER_CERT?.replace(/\\n/g, '\n'),
    key: process.env.TELLER_KEY?.replace(/\\n/g, '\n'),
  }),
  key: env('TOKEN_ENCRYPTION_KEY'),
  verify: createVerifier(env('NEON_AUTH_JWKS_URL'), env('NEON_AUTH_BASE_URL')),
  parseTrigger: async (req) => ({ ok: (await parseTriggerDelivery(req)).ok }),
});
