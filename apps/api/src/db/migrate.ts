/**
 * Applique les migrations en attente (dossier drizzle/), puis rend la main.
 * Lancé au démarrage du conteneur, avant l'API : une mise à jour n'exige aucune commande en plus.
 * Usage : node dist/db/migrate.js   (DATABASE_URL dans l'environnement)
 */
import { join } from 'node:path';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL manquant');
  process.exit(1);
}

const pool = new pg.Pool({ connectionString: url, max: 1 });
// La base peut démarrer après l'API (coupure de courant) : on attend jusqu'à 2 minutes.
for (let attempt = 1; ; attempt++) {
  try {
    await pool.query('select 1');
    break;
  } catch (e) {
    if (attempt >= 60) throw e;
    console.log(`Base de données pas encore prête (${attempt}/60)…`);
    await new Promise((r) => setTimeout(r, 2000));
  }
}
await migrate(drizzle(pool), { migrationsFolder: join(import.meta.dirname, '../../drizzle') });
console.log('Migrations à jour.');
await pool.end();
