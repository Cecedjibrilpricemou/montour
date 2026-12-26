import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

/**
 * Le test de charge a sa propre base (qms_charge) : il peut tourner pendant que la suite e2e
 * vide et recrée qms_test, sans que l'un fausse l'autre.
 */
export const CHARGE_DB_URL =
  process.env.CHARGE_DATABASE_URL ?? 'postgres://djibril:djibril_dev@localhost:3005/qms_charge';

export default async function setup() {
  const name = new URL(CHARGE_DB_URL).pathname.slice(1);
  const admin = new pg.Pool({ connectionString: CHARGE_DB_URL.replace(/\/[^/?]+(\?|$)/, '/postgres$1') });
  const { rowCount } = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
  if (!rowCount) await admin.query(`CREATE DATABASE "${name.replace(/"/g, '')}"`);
  await admin.end();

  const pool = new pg.Pool({ connectionString: CHARGE_DB_URL });
  await pool.query('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await migrate(drizzle(pool), { migrationsFolder: './drizzle' });
  await pool.end();
}
