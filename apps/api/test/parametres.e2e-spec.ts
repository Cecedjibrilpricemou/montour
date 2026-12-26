import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { eq } from 'drizzle-orm';
import { createTestApp, getDb, mailbox, resetDb, sessionCookie } from './helpers.js';
import { UsersService } from '../src/auth/users.service.js';
import { auditLogs } from '../src/db/schema.js';
import { Mailer, type MailMessage } from '../src/mail/mailer.js';

const PWD = 'MotDePasse#2026';

class BrokenMailer extends Mailer {
  async send(_m: MailMessage): Promise<void> {
    throw new Error('Envoi refusé (401)');
  }
}

/**
 * Paramètres de la plateforme, pour l'éditeur : ce qui est réglé au déploiement, dit en clair
 * (jamais de clé ni de jeton), et un e-mail de test envoyé à soi-même.
 */
describe('Paramètres de la plateforme (super-administrateur)', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let superAdmin: string;

  async function start(env: Record<string, string> = {}, mailer?: Mailer) {
    app = await createTestApp(env, mailer ? (b) => b.overrideProvider(Mailer).useValue(mailer) : undefined);
    http = request(app.getHttpServer());
    await resetDb(getDb(app));
    const users = app.get(UsersService);
    await users.create({ email: 'super@qms.test', fullName: 'Fatou Camara', password: PWD, roles: ['SUPER_ADMIN'], organizationId: null, agencyId: null });
    await users.create({ email: 'admin@client.test', fullName: 'Admin', password: PWD, roles: ['ADMIN'], organizationId: null, agencyId: null });
    superAdmin = sessionCookie(await http.post('/api/auth/login').send({ email: 'super@qms.test', password: PWD }).expect(201));
  }
  afterEach(() => app?.close());

  it('réglages en clair : adresse publique, envoi des e-mails, code de connexion, bornes, dossier', async () => {
    await start({
      PUBLIC_URL: 'https://qms.exemple.gn',
      MAIL_TRANSPORT: 'log',
      MAIL_FROM: 'noreply@exemple.gn',
      MAIL_FROM_NAME: 'QMS Guinée',
      KIOSK_LOCK_FORCED: 'true',
      SESSION_TTL_HOURS: '10',
    });
    const res = await http.get('/api/platform/settings').set('Cookie', superAdmin).expect(200);
    expect(res.body).toEqual({
      mode: 'agency',
      publicUrl: 'https://qms.exemple.gn',
      mail: { service: 'log', ready: true, senderName: 'QMS Guinée', senderEmail: 'noreply@exemple.gn' },
      loginCode: false,
      sessionHours: 10,
      kioskLockForced: true,
      centralServer: false,
      documents: { maxBytes: 5 * 1024 * 1024, types: ['application/pdf', 'image/jpeg', 'image/png'] },
    });
  });

  it('jamais de secret dans la réponse (clé du service d’envoi, jeton de synchronisation)', async () => {
    const key = 'cle-brevo-de-test-0123456789';
    const token = 'jeton-de-synchronisation-0123456789abcdef';
    await start({
      MAIL_TRANSPORT: 'brevo',
      BREVO_API_KEY: key,
      BREVO_API_URL: 'http://127.0.0.1:9/v3',
      MAIL_FROM: 'noreply@exemple.gn',
      CLOUD_URL: 'https://central.exemple.gn',
      SYNC_TOKEN: token,
    });
    const res = await http.get('/api/platform/settings').set('Cookie', superAdmin).expect(200);
    const body = JSON.stringify(res.body);
    expect(body).not.toContain(key);
    expect(body).not.toContain(token);
    expect(res.body.mail).toMatchObject({ service: 'brevo', ready: true });
    expect(res.body.centralServer).toBe(true);
  });

  it('aucun service d’envoi : signalé comme non prêt', async () => {
    await start();
    const res = await http.get('/api/platform/settings').set('Cookie', superAdmin).expect(200);
    expect(res.body.mail).toMatchObject({ service: 'none', ready: false });
  });

  it('e-mail de test envoyé à l’éditeur connecté, et inscrit au journal', async () => {
    await start();
    const res = await http.post('/api/platform/test-email').set('Cookie', superAdmin).expect(201);
    expect(res.body).toEqual({ sentTo: 'super@qms.test' });
    const [m] = mailbox(app).sent;
    expect(m!.to.email).toBe('super@qms.test');
    expect(m!.subject).toMatch(/test/i);
    expect(m!.text).toContain('Fatou Camara');
    const audit = await getDb(app).select().from(auditLogs).where(eq(auditLogs.action, 'platform.test-email'));
    expect(audit).toHaveLength(1);
  });

  it('e-mail de test impossible : 502 avec un message clair, sans détail technique', async () => {
    await start({}, new BrokenMailer());
    const res = await http.post('/api/platform/test-email').set('Cookie', superAdmin).expect(502);
    expect(res.body.message).toMatch(/n’a pas pu être envoyé à super@qms\.test/);
    expect(res.body.message).not.toContain('401');
  });

  it('réservé à l’éditeur (403 pour l’administrateur d’un client)', async () => {
    await start();
    const admin = sessionCookie(await http.post('/api/auth/login').send({ email: 'admin@client.test', password: PWD }).expect(201));
    await http.get('/api/platform/settings').set('Cookie', admin).expect(403);
    await http.post('/api/platform/test-email').set('Cookie', admin).expect(403);
  });
});
