import { config } from 'dotenv';
import { defineConfig } from 'drizzle-kit';

// `neon deploy` writes .env.local (or .env if it exists).
config({ path: ['.env.local', '.env'], quiet: true });

export default defineConfig({
  dialect: 'postgresql',
  schema: './db/schema.ts',
  out: './db/migrations',
  // Migrations use the direct (unpooled) connection.
  dbCredentials: { url: process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL ?? '' },
});
