import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createTestApp, getDb, resetDb, sessionCookie } from './helpers.js';
import { provisionAgency, type Agency } from './fixtures.js';
import { UsersService } from '../src/auth/users.service.js';
import { Mailer, type MailMessage } from '../src/mail/mailer.js';
import { loginChallenges, sessions, trustedDevices } from '../src/db/schema.js';

const PWD = 'MotDePasse#2026';
const OTP_ENV = { OTP_MODE: 'email', MAIL_TRANSPORT: 'log' };

/** Boîte aux lettres de test : garde les messages au lieu de les envoyer. */
class FakeMailer extends Mailer {
  sent: MailMessage[] = [];
  fail = false;
  async send(m: MailMessage) {
    if (this.fail) throw new Error('réseau indisponible');
    this.sent.push(m);
  }
  lastCode(): string {
    const m = this.sent.at(-1);
    const code = m?.text.match(/\b(\d{6})\b/)?.[1];
    if (!code) throw new Error('Aucun code envoyé');
    return code;
  }
}

const trustedCookie = (res: { headers: Record<string, unknown> }) => {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : raw ? [String(raw)] : [];
  return list.find((c: string) => c.startsWith('qms_trusted='));
};

/**
 * Connexion en deux étapes : mot de passe, puis code à usage unique envoyé par e-mail (Brevo).
 * Un poste de confiance évite le code pendant 30 jours — et permet de travailler sans Internet.
 */
describe('Connexion avec code par e-mail (OTP)', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let mail: FakeMailer;
  let bank: Agency;
  let agentId: string;

  const login = (email = 'agent@otp.test', password = PWD, cookie?: string) => {
    const r = http.post('/api/auth/login').send({ email, password });
    return cookie ? r.set('Cookie', cookie) : r;
  };
  const verify = (challenge: string, code: string, trustDevice = false) =>
    http.post('/api/auth/otp/verify').send({ challenge, code, trustDevice });

  beforeAll(async () => {
    mail = new FakeMailer();
    app = await createTestApp(OTP_ENV, (b) => b.overrideProvider(Mailer).useValue(mail));
    http = request(app.getHttpServer());
  });
  afterAll(() => app.close());

  beforeEach(async () => {
    mail.sent = [];
    mail.fail = false;
    await resetDb(getDb(app));
    bank = await provisionAgency(app, 'BANK', 1);
    agentId = (
      await app.get(UsersService).create({
        email: 'agent@otp.test', fullName: 'Mariama Diallo', password: PWD, roles: ['AGENT'],
        organizationId: bank.organization.id, agencyId: bank.agency.id,
      })
    ).id;
  });

  it('mot de passe correct : pas encore de session, un code part par e-mail', async () => {
    const res = await login().expect(202);
    expect(res.body).toMatchObject({ otpRequired: true, email: 'a***t@otp.test', resendInSeconds: 60, trustDays: 30 });
    expect(res.body.challenge).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(res.body.user).toBeUndefined();
    expect(String(res.headers['set-cookie'] ?? '')).not.toContain('qms_session=');
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0].to).toEqual({ email: 'agent@otp.test', name: 'Mariama Diallo' });
    expect(mail.sent[0].subject).toMatch(/code/i);
    expect(mail.sent[0].subject).not.toMatch(/\d{6}/); // pas de code sur l'écran verrouillé
    expect(mail.sent[0].html).toContain(mail.lastCode());
    expect(mail.sent[0].text).toMatch(/10 minutes/);
  });

  it('bon code : session ouverte (cookie) et utilisateur renvoyé', async () => {
    const { challenge } = (await login().expect(202)).body;
    const res = await verify(challenge, mail.lastCode()).expect(201);
    expect(res.body.user).toMatchObject({ id: agentId, email: 'agent@otp.test' });
    await http.get('/api/auth/me').set('Cookie', sessionCookie(res)).expect(200);
    // Le code ne sert qu'une fois.
    await verify(challenge, mail.lastCode()).expect(401);
  });

  it('le code est en base sous forme d’empreinte liée au défi (inutilisable seul)', async () => {
    const { challenge } = (await login().expect(202)).body;
    const rows = await getDb(app).select().from(loginChallenges);
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(mail.lastCode());
    expect(JSON.stringify(rows)).not.toContain(challenge);
  });

  it('mauvais code : refus avec essais restants ; au 5e échec le défi est détruit', async () => {
    const { challenge } = (await login().expect(202)).body;
    const good = mail.lastCode();
    const bad = good === '000000' ? '111111' : '000000';
    const first = await verify(challenge, bad).expect(401);
    expect(first.body.message).toMatch(/4 essais/);
    for (let i = 0; i < 3; i++) await verify(challenge, bad).expect(401);
    const last = await verify(challenge, bad).expect(401);
    expect(last.body.message).toMatch(/recommencez/i);
    await verify(challenge, good).expect(401);
    expect(await getDb(app).select().from(loginChallenges)).toEqual([]);
  });

  it('code expiré : refusé', async () => {
    const { challenge } = (await login().expect(202)).body;
    await getDb(app).update(loginChallenges).set({ expiresAt: new Date(Date.now() - 1000) });
    const res = await verify(challenge, mail.lastCode()).expect(401);
    expect(res.body.message).toMatch(/expiré/i);
  });

  it('renvoi du code : attendre 60 s, puis nouveau code (l’ancien ne marche plus)', async () => {
    const { challenge } = (await login().expect(202)).body;
    const old = mail.lastCode();
    const early = await http.post('/api/auth/otp/resend').send({ challenge }).expect(429);
    expect(early.body.message).toMatch(/\d+ s/);
    await getDb(app).update(loginChallenges).set({ lastSentAt: new Date(Date.now() - 61_000) });
    const res = await http.post('/api/auth/otp/resend').send({ challenge }).expect(201);
    expect(res.body).toMatchObject({ resendInSeconds: 60 });
    expect(mail.sent).toHaveLength(2);
    const fresh = mail.lastCode();
    if (fresh !== old) await verify(challenge, old).expect(401);
    await verify(challenge, fresh).expect(201);
  });

  it('au plus 5 envois par connexion', async () => {
    const { challenge } = (await login().expect(202)).body;
    for (let i = 0; i < 4; i++) {
      await getDb(app).update(loginChallenges).set({ lastSentAt: new Date(Date.now() - 61_000) });
      await http.post('/api/auth/otp/resend').send({ challenge }).expect(201);
    }
    await getDb(app).update(loginChallenges).set({ lastSentAt: new Date(Date.now() - 61_000) });
    const res = await http.post('/api/auth/otp/resend').send({ challenge }).expect(429);
    expect(res.body.message).toMatch(/recommencez/i);
  });

  it('mauvais mot de passe : aucun e-mail', async () => {
    await login('agent@otp.test', 'Mauvais#2026').expect(401);
    await login('inconnu@otp.test', PWD).expect(401);
    expect(mail.sent).toEqual([]);
  });

  it('e-mail impossible à envoyer (pas d’Internet) : message clair, rien ne reste', async () => {
    mail.fail = true;
    const res = await login().expect(503);
    expect(res.body.message).toMatch(/code/i);
    expect(res.body.message).toMatch(/poste de confiance/i);
    expect(await getDb(app).select().from(loginChallenges)).toEqual([]);
  });

  it('poste de confiance : plus de code sur ce poste, même sans Internet', async () => {
    const { challenge } = (await login().expect(202)).body;
    const res = await verify(challenge, mail.lastCode(), true).expect(201);
    const raw = trustedCookie(res)!;
    expect(raw).toMatch(/HttpOnly/i);
    expect(raw).toMatch(/SameSite=Strict/i);
    expect(raw).toMatch(/Path=\/api\/auth/i);
    expect(raw).toMatch(/Max-Age=2592000/); // 30 jours
    const trusted = raw.split(';')[0];
    expect(await getDb(app).select().from(trustedDevices)).toHaveLength(1);

    mail.sent = [];
    mail.fail = true; // Internet coupé
    const again = await login('agent@otp.test', PWD, trusted).expect(201);
    expect(again.body.user.id).toBe(agentId);
    expect(sessionCookie(again)).toMatch(/^qms_session=/);
    expect(mail.sent).toEqual([]);
    // Le mot de passe reste exigé.
    await login('agent@otp.test', 'Mauvais#2026', trusted).expect(401);
  });

  it('le poste de confiance d’un collègue ne dispense pas du code', async () => {
    await app.get(UsersService).create({
      email: 'autre@otp.test', fullName: 'Autre', password: PWD, roles: ['AGENT'],
      organizationId: bank.organization.id, agencyId: bank.agency.id,
    });
    const { challenge } = (await login().expect(202)).body;
    const trusted = trustedCookie(await verify(challenge, mail.lastCode(), true).expect(201))!.split(';')[0];
    await login('autre@otp.test', PWD, trusted).expect(202);
  });

  it('deux agents sur le même poste : chacun garde sa confiance', async () => {
    await app.get(UsersService).create({
      email: 'b@otp.test', fullName: 'B', password: PWD, roles: ['AGENT'],
      organizationId: bank.organization.id, agencyId: bank.agency.id,
    });
    const a = (await login().expect(202)).body.challenge;
    const ca = trustedCookie(await verify(a, mail.lastCode(), true).expect(201))!.split(';')[0];
    const b = (await login('b@otp.test', PWD, ca).expect(202)).body.challenge;
    const cab = trustedCookie(await http.post('/api/auth/otp/verify').set('Cookie', ca).send({ challenge: b, code: mail.lastCode(), trustDevice: true }).expect(201))!.split(';')[0];
    await login('agent@otp.test', PWD, cab).expect(201);
    await login('b@otp.test', PWD, cab).expect(201);
  });

  it('mot de passe changé par l’administrateur : la confiance des postes tombe aussi', async () => {
    const { challenge } = (await login().expect(202)).body;
    const trusted = trustedCookie(await verify(challenge, mail.lastCode(), true).expect(201))!.split(';')[0];
    await app.get(UsersService).setPassword(agentId, 'Nouveau#2026');
    expect(await getDb(app).select().from(trustedDevices)).toEqual([]);
    expect(await getDb(app).select().from(sessions)).toEqual([]);
    await login('agent@otp.test', 'Nouveau#2026', trusted).expect(202);
  });
});

describe('Envoi par Brevo', () => {
  let brevo: Server;
  let url: string;
  let received: { path?: string; headers: IncomingMessage['headers']; body: Record<string, unknown> }[];
  let status = 201;

  beforeAll(async () => {
    brevo = createServer((req, res) => {
      let data = '';
      req.on('data', (c) => (data += c));
      req.on('end', () => {
        received.push({ path: req.url, headers: req.headers, body: JSON.parse(data || '{}') });
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(status < 300 ? '{"messageId":"<x@brevo>"}' : '{"code":"unauthorized","message":"Key not found"}');
      });
    });
    await new Promise<void>((r) => brevo.listen(0, '127.0.0.1', r));
    url = `http://127.0.0.1:${(brevo.address() as AddressInfo).port}/v3`;
  });
  afterAll(() => new Promise((r) => brevo.close(r)));
  beforeEach(() => {
    received = [];
    status = 201;
  });

  async function appWithBrevo() {
    const app = await createTestApp({
      OTP_MODE: 'email', MAIL_TRANSPORT: 'brevo', BREVO_API_KEY: 'xkeysib-test-0000', BREVO_API_URL: url,
      MAIL_FROM: 'no-reply@qms.test', MAIL_FROM_NAME: 'QMS Banque',
    });
    await resetDb(getDb(app));
    const bank = await provisionAgency(app, 'BANK', 1);
    await app.get(UsersService).create({
      email: 'agent@brevo.test', fullName: 'Agent Brevo', password: PWD, roles: ['AGENT'],
      organizationId: bank.organization.id, agencyId: bank.agency.id,
    });
    return app;
  }

  it('appelle l’API transactionnelle de Brevo (clé dans l’en-tête, expéditeur, destinataire)', async () => {
    const app = await appWithBrevo();
    await request(app.getHttpServer()).post('/api/auth/login').send({ email: 'agent@brevo.test', password: PWD }).expect(202);
    expect(received).toHaveLength(1);
    const r = received[0];
    expect(r.path).toBe('/v3/smtp/email');
    expect(r.headers['api-key']).toBe('xkeysib-test-0000');
    expect(r.headers['content-type']).toMatch(/application\/json/);
    expect(r.body).toMatchObject({
      sender: { email: 'no-reply@qms.test', name: 'QMS Banque' },
      to: [{ email: 'agent@brevo.test', name: 'Agent Brevo' }],
    });
    expect(String(r.body.htmlContent)).toMatch(/\d{6}/);
    expect(String(r.body.textContent)).toMatch(/\d{6}/);
    await app.close();
  });

  it('Brevo refuse (clé invalide) : 503 et aucun défi en attente', async () => {
    status = 401;
    const app = await appWithBrevo();
    await request(app.getHttpServer()).post('/api/auth/login').send({ email: 'agent@brevo.test', password: PWD }).expect(503);
    expect(await getDb(app).select().from(loginChallenges)).toEqual([]);
    await app.close();
  });
});

describe('Limite de tentatives par adresse', () => {
  it('au-delà de la limite par minute : 429', async () => {
    const app = await createTestApp({ AUTH_RATE_LIMIT: '3' });
    const http = request(app.getHttpServer());
    for (let i = 0; i < 3; i++) await http.post('/api/auth/login').send({ email: 'x@y.test', password: 'Mauvais#2026' }).expect(401);
    const res = await http.post('/api/auth/login').send({ email: 'x@y.test', password: 'Mauvais#2026' }).expect(429);
    expect(res.body.message).toMatch(/trop de tentatives/i);
    await app.close();
  });
});

describe('Configuration', () => {
  it('OTP par e-mail sans moyen d’envoi : démarrage refusé ; journal interdit en production', async () => {
    const { validateEnv } = await import('../src/config/env.js');
    const base = { DATABASE_URL: 'postgres://u:p@localhost:1/x' };
    expect(() => validateEnv({ ...base, OTP_MODE: 'email' })).toThrow(/MAIL_TRANSPORT/);
    expect(() => validateEnv({ ...base, OTP_MODE: 'email', MAIL_TRANSPORT: 'brevo' })).toThrow(/BREVO_API_KEY/);
    expect(() => validateEnv({ ...base, NODE_ENV: 'production', OTP_MODE: 'email', MAIL_TRANSPORT: 'log' })).toThrow(/production/);
    expect(validateEnv({ ...base }).OTP_MODE).toBe('off');
  });
});
