import { Test, type TestingModuleBuilder } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { ConfigService } from '@nestjs/config';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/bootstrap.js';
import { validateEnv } from '../src/config/env.js';
import { DB, type Db } from '../src/db/db.module.js';

/**
 * Application complète sur la base de test. `env` remplace des variables d'environnement
 * pour cette application seulement (ex. un serveur central `APP_MODE=cloud` sur une autre base).
 */
export async function createTestApp(
  env: Record<string, string> = {},
  override?: (b: TestingModuleBuilder) => TestingModuleBuilder,
): Promise<INestApplication> {
  let builder = Test.createTestingModule({ imports: [AppModule] });
  if (override) builder = override(builder);
  if (Object.keys(env).length) {
    builder = builder.overrideProvider(ConfigService).useValue(new ConfigService(validateEnv({ ...process.env, ...env })));
  }
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication({ logger: false });
  configureApp(app);
  await app.init();
  return app;
}

export function getDb(app: INestApplication): Db {
  return app.get<Db>(DB);
}

/** Vide toutes les tables entre deux tests. */
export async function resetDb(db: Db): Promise<void> {
  await db.execute(sql`
    TRUNCATE sessions, login_challenges, trusted_devices, sync_credentials, outbox, audit_logs, devices, ticket_events, ticket_steps, tickets, daily_sequences,
      reject_reasons, counter_services, counters, users, services, agencies, organizations
    RESTART IDENTITY CASCADE`);
}

/** Cookie de session posé par `POST /api/auth/login`, à renvoyer tel quel : `.set('Cookie', …)`. */
export function sessionCookie(res: { headers: Record<string, unknown> }): string {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : raw ? [String(raw)] : [];
  const c = list.find((x: string) => x.startsWith('qms_session='));
  if (!c) throw new Error('Pas de cookie de session dans la réponse');
  return c.split(';')[0];
}
