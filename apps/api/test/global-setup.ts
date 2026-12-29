import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

export const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://djibril:djibril_dev@localhost:3005/qms_test';
/** Base du serveur central pour les tests de synchronisation : même serveur, autre base. */
export const TEST_CLOUD_DB_URL =
  process.env.TEST_CLOUD_DATABASE_URL ?? TEST_DB_URL.replace(/\/[^/?]+(\?|$)/, '/qms_test_cloud$1');

async function recreate(url: string) {
  const pool = new pg.Pool({ connectionString: url });
  await pool.query('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await migrate(drizzle(pool), { migrationsFolder: './drizzle' });
  await pool.end();
}

/** Repart de bases vides (agence et cloud) et applique toutes les migrations avant la série de tests. */
export default async function setup() {
  const admin = new pg.Pool({ connectionString: TEST_DB_URL });
  const name = new URL(TEST_CLOUD_DB_URL).pathname.slice(1);
  const { rowCount } = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
  if (!rowCount) await admin.query(`CREATE DATABASE "${name.replace(/"/g, '')}"`);
  await admin.end();
  await recreate(TEST_DB_URL);
  await recreate(TEST_CLOUD_DB_URL);
}
