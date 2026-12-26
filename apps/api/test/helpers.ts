import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/bootstrap.js';
import { DB, type Db } from '../src/db/db.module.js';

export async function createTestApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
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
    TRUNCATE outbox, audit_logs, devices, ticket_events, ticket_steps, tickets, daily_sequences,
      reject_reasons, counter_services, counters, users, services, agencies, organizations
    RESTART IDENTITY CASCADE`);
}
