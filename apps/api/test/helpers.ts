import { Test, type TestingModuleBuilder } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type request from 'supertest';
import { clientDocuments } from '@qms/shared';
import { ConfigService } from '@nestjs/config';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/bootstrap.js';
import { validateEnv } from '../src/config/env.js';
import { DB, type Db } from '../src/db/db.module.js';
import { Mailer, type MailMessage } from '../src/mail/mailer.js';
import { seedDefaultSectors } from '../src/sectors/sectors.defaults.js';

/**
 * Boîte d'envoi des tests : garde les e-mails au lieu de les envoyer. Chaque application de test
 * en a une (aucun test ne peut envoyer un vrai e-mail) ; un test peut la remplacer.
 */
export class RecordingMailer extends Mailer {
  sent: MailMessage[] = [];
  async send(m: MailMessage): Promise<void> {
    this.sent.push(m);
  }
}

/** E-mails « envoyés » par l'application de test. */
export function mailbox(app: INestApplication): RecordingMailer {
  return app.get(Mailer) as RecordingMailer;
}

/** Mot de passe contenu dans un e-mail d'accès (ligne « Mot de passe : … »). */
export function mailedPassword(m: MailMessage): string {
  const found = /Mot de passe\s*:\s*(\S+)/.exec(m.text);
  if (!found) throw new Error(`Pas de mot de passe dans l'e-mail « ${m.subject} »`);
  return found[1]!;
}

/**
 * Application complète sur la base de test. `env` remplace des variables d'environnement
 * pour cette application seulement (ex. un serveur central `APP_MODE=cloud` sur une autre base).
 */
export async function createTestApp(
  env: Record<string, string> = {},
  override?: (b: TestingModuleBuilder) => TestingModuleBuilder,
): Promise<INestApplication> {
  let builder = Test.createTestingModule({ imports: [AppModule] });
  // Le vrai client Brevo n'est gardé que s'il vise un faux serveur Brevo local (tests de l'envoi).
  const localBrevo = env.MAIL_TRANSPORT === 'brevo' && /^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(env.BREVO_API_URL ?? '');
  if (!localBrevo) builder = builder.overrideProvider(Mailer).useValue(new RecordingMailer());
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
    TRUNCATE notifications, visits, sessions, login_challenges, trusted_devices, sync_credentials, outbox, audit_logs, devices, ticket_events, ticket_steps, tickets, daily_sequences,
      reject_reasons, counter_services, counters, users, services, agencies, organizations, sectors
    RESTART IDENTITY CASCADE`);
  await seedDefaultSectors(db);
}

/** Cookie de session posé par `POST /api/auth/login`, à renvoyer tel quel : `.set('Cookie', …)`. */
export function sessionCookie(res: { headers: Record<string, unknown> }): string {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : raw ? [String(raw)] : [];
  const c = list.find((x: string) => x.startsWith('qms_session='));
  if (!c) throw new Error('Pas de cookie de session dans la réponse');
  return c.split(';')[0];
}

/** Plus petit PDF utile aux tests : les pièces sont reconnues à leur contenu (« %PDF- »). */
export const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

type Fields = Record<string, unknown>;

/**
 * Création d'un client comme le fait l'application web : formulaire multipart, avec un fichier par
 * pièce. Sans `files`, joint un PDF pour chaque pièce obligatoire du secteur.
 */
export function postClient(
  http: ReturnType<typeof request>,
  cookie: string,
  body: Fields,
  files?: Record<string, Buffer | { buffer: Buffer; filename: string }>,
) {
  let req = http.post('/api/organizations').set('Cookie', cookie);
  const field = (name: string, value: unknown) => {
    if (value === undefined) return;
    if (value !== null && typeof value === 'object') {
      for (const [k, v] of Object.entries(value as Fields)) field(`${name}[${k}]`, v);
    } else req = req.field(name, String(value as string | number | boolean));
  };
  for (const [k, v] of Object.entries(body)) field(k, v);
  const attached =
    files ??
    Object.fromEntries(
      clientDocuments(String(body.sector))
        .filter((d) => d.required)
        .map((d) => [d.code, PDF]),
    );
  for (const [code, f] of Object.entries(attached)) {
    req = Buffer.isBuffer(f)
      ? req.attach(code, f, { filename: `${code.toLowerCase()}.pdf`, contentType: 'application/pdf' })
      : req.attach(code, f.buffer, f.filename);
  }
  return req;
}
