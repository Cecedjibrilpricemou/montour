import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

/** Repart d'une base vide et applique toutes les migrations avant la série de tests. */
export default async function setup() {
  const url = process.env.TEST_DATABASE_URL ?? 'postgres://djibril:djibril_dev@localhost:3005/qms_test';
  const pool = new pg.Pool({ connectionString: url });
  await pool.query('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await migrate(drizzle(pool), { migrationsFolder: './drizzle' });
  await pool.end();
}
