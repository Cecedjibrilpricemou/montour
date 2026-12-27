import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp, getDb, mailbox, mailedPassword, postClient, resetDb, sessionCookie } from './helpers.js';
import { provisionAgency, type Agency } from './fixtures.js';
import { UsersService } from '../src/auth/users.service.js';
import { Mailer, type MailMessage } from '../src/mail/mailer.js';
import { organizations, users } from '../src/db/schema.js';
import { eq } from 'drizzle-orm';

const PWD = 'MotDePasse#2026';

/** Service d'envoi en panne (Brevo injoignable, clé refusée…). */
class BrokenMailer extends Mailer {
  async send(_m: MailMessage): Promise<void> {
    throw new Error('Service d’envoi injoignable');
  }
}

/**
 * Accès des nouveaux comptes par e-mail : le mot de passe est généré par le serveur et envoyé au
 * titulaire avec le lien de connexion. Personne ne le saisit, personne ne le voit à l'écran, il
 * n'apparaît dans aucune réponse ni dans le journal.
 */
describe('Accès envoyés par e-mail (aucun mot de passe affiché ni saisi)', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let superAdmin: string;
  let admin: string;
  let bank: Agency;

  const login = async (email: string, password: string) =>
    sessionCookie(await http.post('/api/auth/login').send({ email, password }).expect(201));

  async function start(env: Record<string, string> = {}, mailer?: Mailer) {
    app = await createTestApp(env, mailer ? (b) => b.overrideProvider(Mailer).useValue(mailer) : undefined);
    http = request(app.getHttpServer());
    await resetDb(getDb(app));
    const svc = app.get(UsersService);
    await svc.create({ email: 'super@a.test', fullName: 'Super', password: PWD, roles: ['SUPER_ADMIN'], organizationId: null, agencyId: null });
    bank = await provisionAgency(app, 'BANK', 1);
    await svc.create({ email: 'admin@a.test', fullName: 'Admin', password: PWD, roles: ['ADMIN'], organizationId: bank.organization.id, agencyId: null });
    superAdmin = await login('super@a.test', PWD);
    admin = await login('admin@a.test', PWD);
  }
  afterEach(() => app?.close());

  const newClient = (extra: Record<string, unknown> = {}) => ({
    organizationName: 'United Bank',
    sector: 'BANK',
    admin: { email: 'Gouro@UBA.test', fullName: 'Gouro Price', ...extra },
  });

  describe('création d’un client (compte et administrateur seulement)', () => {
    it('le client est créé sans agence : c’est son administrateur qui les créera', async () => {
      await start();
      const res = await postClient(http, superAdmin, newClient()).expect(201);
      expect(res.body.organization).toMatchObject({ name: 'United Bank', sector: 'BANK' });
      expect(res.body.admin).toMatchObject({ roles: ['ADMIN'], organizationId: res.body.organization.id, agencyId: null });
      expect(res.body).not.toHaveProperty('agency');
      const list = await http.get('/api/organizations').set('Cookie', superAdmin).expect(200);
      expect(list.body.find((c: { name: string }) => c.name === 'United Bank').agencies).toEqual([]);
    });

    it('les champs d’agence ne sont plus acceptés à la création du client (400)', async () => {
      await start();
      await postClient(http, superAdmin, { ...newClient(), agencyCode: 'UBA', agencyName: 'Agence UBA', counterCount: 2 })
        .expect(400);
    });

    it('l’administrateur du client reçoit le lien et un mot de passe généré, qui fonctionne', async () => {
      await start();
      const res = await postClient(http, superAdmin, newClient()).expect(201);
      expect(res.body.admin).toMatchObject({ email: 'gouro@uba.test' });
      expect(res.body.accessSentTo).toBe('gouro@uba.test');

      const sent = mailbox(app).sent;
      expect(sent).toHaveLength(1);
      const mail = sent[0]!;
      expect(mail.to).toEqual({ email: 'gouro@uba.test', name: 'Gouro Price' });
      expect(mail.subject).toMatch(/accès/i);
      expect(mail.text).toContain('United Bank');
      expect(mail.text).toMatch(/http:\/\/127\.0\.0\.1:\d+\/connexion/);
      expect(mail.text).toContain('gouro@uba.test');
      const password = mailedPassword(mail);
      expect(password).toMatch(/^[A-Za-z0-9]{16}$/);
      expect(mail.subject).not.toContain(password);
      expect(mail.html).toContain(password);

      // Ni la réponse ni le journal ne contiennent le mot de passe ; il permet de se connecter.
      expect(JSON.stringify(res.body)).not.toContain(password);
      const audit = await getDb(app).query.auditLogs.findMany();
      expect(JSON.stringify(audit)).not.toContain(password);
      await login('gouro@uba.test', password);
    });

    it('un mot de passe saisi est refusé (400) : seul le serveur le génère', async () => {
      await start();
      await postClient(http, superAdmin, newClient({ password: 'Choisi#2026' }))
        .expect(400);
      expect(mailbox(app).sent).toHaveLength(0);
    });

    it('e-mail impossible à envoyer : 502 et rien n’est créé', async () => {
      await start({}, new BrokenMailer());
      const res = await postClient(http, superAdmin, newClient()).expect(502);
      expect(res.body.message).toMatch(/e-mail.*gouro@uba\.test/i);
      expect(res.body.message).toMatch(/rien n’a été créé/i);
      expect(res.body.message).toMatch(/réessayez dans quelques minutes/i);
      // Message pour l'utilisateur : la raison technique reste dans le journal du serveur.
      expect(res.body.message).not.toContain('Service d’envoi injoignable');
      const db = getDb(app);
      expect(await db.select().from(organizations).where(eq(organizations.name, 'United Bank'))).toHaveLength(0);
      expect(await db.select().from(users).where(eq(users.email, 'gouro@uba.test'))).toHaveLength(0);
    });

    it('PUBLIC_URL : le lien pointe vers l’adresse publique de la plateforme', async () => {
      await start({ PUBLIC_URL: 'https://qms.exemple.gn' });
      await postClient(http, superAdmin, newClient()).expect(201);
      expect(mailbox(app).sent[0]!.text).toContain('https://qms.exemple.gn/connexion');
    });
  });

  describe('le client crée ses agences', () => {
    const agency = { agencyCode: 'KIP', agencyName: 'Agence de Kipé', counterCount: 3 };

    it('l’administrateur du client crée une agence (services du modèle, guichets)', async () => {
      await start();
      const res = await http
        .post(`/api/organizations/${bank.organization.id}/agencies`)
        .set('Cookie', admin)
        .send(agency)
        .expect(201);
      expect(res.body.agency).toMatchObject({ code: 'KIP', name: 'Agence de Kipé', organizationId: bank.organization.id });
      expect(res.body.counters).toHaveLength(3);
      const mine = await http.get('/api/agencies').set('Cookie', admin).expect(200);
      expect(mine.body.map((a: { name: string }) => a.name)).toContain('Agence de Kipé');
    });

    it('pas pour un autre client, ni pour un administrateur d’agence (403)', async () => {
      await start();
      const other = await provisionAgency(app, 'CLINIC', 1);
      await http.post(`/api/organizations/${other.organization.id}/agencies`).set('Cookie', admin).send(agency).expect(403);
      await app.get(UsersService).create({
        email: 'chef-agence@a.test',
        fullName: 'Admin d’agence',
        password: PWD,
        roles: ['ADMIN'],
        organizationId: bank.organization.id,
        agencyId: bank.agency.id,
      });
      const agencyAdmin = await login('chef-agence@a.test', PWD);
      await http.post(`/api/organizations/${bank.organization.id}/agencies`).set('Cookie', agencyAdmin).send(agency).expect(403);
    });

    it('l’administrateur du client crée l’administrateur d’une agence, qui reçoit son accès', async () => {
      await start();
      const res = await http
        .post('/api/users')
        .set('Cookie', admin)
        .send({ email: 'admin-kaloum@a.test', fullName: 'Admin Kaloum', roles: ['ADMIN'], agencyId: bank.agency.id })
        .expect(201);
      expect(res.body).toMatchObject({ roles: ['ADMIN'], agencyId: bank.agency.id });
      await login('admin-kaloum@a.test', mailedPassword(mailbox(app).sent.at(-1)!));
    });
  });

  describe('création d’un utilisateur par l’administrateur', () => {
    const newAgent = (extra: Record<string, unknown> = {}) => ({
      email: 'mariama@a.test',
      fullName: 'Mariama Diallo',
      roles: ['AGENT'],
      agencyId: bank.agency.id,
      ...extra,
    });

    it('l’agent reçoit son accès par e-mail ; la réponse ne contient aucun mot de passe', async () => {
      await start();
      const res = await http.post('/api/users').set('Cookie', admin).send(newAgent()).expect(201);
      expect(res.body.accessSentTo).toBe('mariama@a.test');
      const mail = mailbox(app).sent.at(-1)!;
      expect(mail.to.email).toBe('mariama@a.test');
      const password = mailedPassword(mail);
      expect(JSON.stringify(res.body)).not.toContain(password);
      await login('mariama@a.test', password);
    });

    it('un mot de passe saisi est refusé (400)', async () => {
      await start();
      await http.post('/api/users').set('Cookie', admin).send(newAgent({ password: 'Choisi#2026' })).expect(400);
    });

    it('e-mail impossible à envoyer : 502 et le compte n’est pas créé', async () => {
      await start({}, new BrokenMailer());
      await http.post('/api/users').set('Cookie', admin).send(newAgent()).expect(502);
      expect(await getDb(app).select().from(users).where(eq(users.email, 'mariama@a.test'))).toHaveLength(0);
    });
  });

  describe('nouveau mot de passe envoyé par e-mail', () => {
    const agentId = async () => {
      const id = (
        await app.get(UsersService).create({
          email: 'agent@a.test',
          fullName: 'Agent',
          password: PWD,
          roles: ['AGENT'],
          organizationId: bank.organization.id,
          agencyId: bank.agency.id,
        })
      ).id;
      return id;
    };

    it('l’ancien ne fonctionne plus, le nouveau (reçu par e-mail) oui ; ses sessions sont fermées', async () => {
      await start();
      const id = await agentId();
      const session = await login('agent@a.test', PWD);
      const res = await http.post(`/api/users/${id}/reset-password`).set('Cookie', admin).expect(201);
      expect(res.body).toEqual({ ok: true, accessSentTo: 'agent@a.test' });
      const mail = mailbox(app).sent.at(-1)!;
      expect(mail.subject).toMatch(/nouveau mot de passe/i);
      const password = mailedPassword(mail);
      await http.post('/api/auth/login').send({ email: 'agent@a.test', password: PWD }).expect(401);
      await login('agent@a.test', password);
      await http.get('/api/auth/me').set('Cookie', session).expect(401);
      const audit = await getDb(app).query.auditLogs.findMany();
      expect(audit.map((a) => a.action)).toContain('user.reset-password');
      expect(JSON.stringify(audit)).not.toContain(password);
    });

    it('un mot de passe saisi est refusé (400)', async () => {
      await start();
      const id = await agentId();
      await http.post(`/api/users/${id}/reset-password`).set('Cookie', admin).send({ password: 'Choisi#2026' }).expect(400);
    });

    it('e-mail impossible à envoyer : 502, l’ancien mot de passe reste valable', async () => {
      await start({}, new BrokenMailer());
      const id = await agentId();
      const res = await http.post(`/api/users/${id}/reset-password`).set('Cookie', admin).expect(502);
      expect(res.body.message).toMatch(/inchangé/i);
      await login('agent@a.test', PWD);
    });
  });
  describe('adresse e-mail corrigée par l’administrateur', () => {
    const agentId = async () =>
      (
        await app.get(UsersService).create({
          email: 'agent@a.test', fullName: 'Agent', password: PWD, roles: ['AGENT'],
          organizationId: bank.organization.id, agencyId: bank.agency.id,
        })
      ).id;

    it('nouvel accès envoyé à la bonne adresse seulement ; l’ancienne ne connecte plus ; sessions fermées', async () => {
      await start();
      const id = await agentId();
      const session = await login('agent@a.test', PWD);
      const before = mailbox(app).sent.length;
      const res = await http.post(`/api/users/${id}/email`).set('Cookie', admin).send({ email: ' Agent.Bon@A.test ' }).expect(201);
      expect(res.body).toMatchObject({ id, email: 'agent.bon@a.test', accessSentTo: 'agent.bon@a.test' });
      expect(res.body).not.toHaveProperty('passwordHash');
      const sent = mailbox(app).sent.slice(before);
      expect(sent.map((m) => m.to.email)).toEqual(['agent.bon@a.test']);
      expect(sent[0].text).toMatch(/adresse de votre compte a été corrigée/i);
      const password = mailedPassword(sent[0]);
      await http.post('/api/auth/login').send({ email: 'agent@a.test', password: PWD }).expect(401);
      await http.post('/api/auth/login').send({ email: 'agent@a.test', password }).expect(401);
      await login('agent.bon@a.test', password);
      await http.get('/api/auth/me').set('Cookie', session).expect(401);
      const audit = await getDb(app).query.auditLogs.findMany();
      const entry = audit.find((a) => a.action === 'user.email');
      expect(entry?.data).toEqual({ from: 'agent@a.test', to: 'agent.bon@a.test' });
      expect(JSON.stringify(audit)).not.toContain(password);
    });

    it('adresse déjà prise (409) ou identique (400) : rien n’est envoyé', async () => {
      await start();
      const id = await agentId();
      const before = mailbox(app).sent.length;
      const taken = await http.post(`/api/users/${id}/email`).set('Cookie', admin).send({ email: 'admin@a.test' }).expect(409);
      expect(taken.body.message).toBe('Un compte existe déjà avec cet e-mail');
      const same = await http.post(`/api/users/${id}/email`).set('Cookie', admin).send({ email: 'AGENT@a.test' }).expect(400);
      expect(same.body.message).toBe('C’est déjà l’adresse de ce compte.');
      await http.post(`/api/users/${id}/email`).set('Cookie', admin).send({ email: 'pas-une-adresse' }).expect(400);
      expect(mailbox(app).sent.length).toBe(before);
      await login('agent@a.test', PWD);
    });

    it('sa propre adresse : refusé ici (403)', async () => {
      await start();
      const me = (await http.get('/api/auth/me').set('Cookie', admin).expect(200)).body;
      const res = await http.post(`/api/users/${me.id}/email`).set('Cookie', admin).send({ email: 'autre@a.test' }).expect(403);
      expect(res.body.message).toMatch(/votre propre adresse/i);
    });

    it('e-mail impossible à envoyer : 502, l’adresse et le mot de passe restent les mêmes', async () => {
      await start({}, new BrokenMailer());
      const id = await agentId();
      const res = await http.post(`/api/users/${id}/email`).set('Cookie', admin).send({ email: 'agent.bon@a.test' }).expect(502);
      expect(res.body.message).toMatch(/inchangé/i);
      await login('agent@a.test', PWD);
    });
  });
});
