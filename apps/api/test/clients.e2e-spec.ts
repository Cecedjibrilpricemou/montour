import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { eq } from 'drizzle-orm';
import { createTestApp, getDb, mailbox, mailedPassword, postClient, resetDb, sessionCookie } from './helpers.js';
import { provisionAgency } from './fixtures.js';
import { UsersService } from '../src/auth/users.service.js';
import { agencies, auditLogs, counters, organizations, rejectReasons, services, users } from '../src/db/schema.js';

const PWD = 'MotDePasse#2026';

/**
 * L'éditeur (super-administrateur) crée le compte du client et son administrateur ; le client
 * crée ensuite ses agences (slide 2).
 */
describe('Clients : le compte par l’éditeur, les agences par le client', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let superAdmin: string;

  const login = async (email: string, password = PWD) =>
    sessionCookie(await http.post('/api/auth/login').send({ email, password }).expect(201));

  const newClient = (over: Record<string, unknown> = {}) => ({
    organizationName: 'Banque du Fleuve',
    sector: 'BANK',
    admin: { email: 'Admin@Fleuve.gn', fullName: 'Mariama Diallo' },
    ...over,
  });
  const createClient = async (over: Record<string, unknown> = {}) =>
    (await postClient(http, superAdmin, newClient(over)).expect(201)).body;
  /** Connexion de l'administrateur du client avec le mot de passe reçu par e-mail. */
  const loginClientAdmin = () => login('admin@fleuve.gn', mailedPassword(mailbox(app).sent.at(-1)!));

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
  });
  afterAll(() => app.close());

  beforeEach(async () => {
    await resetDb(getDb(app));
    mailbox(app).sent = [];
    await app.get(UsersService).create({
      email: 'super@qms.test',
      fullName: 'Super',
      password: PWD,
      roles: ['SUPER_ADMIN'],
      organizationId: null,
      agencyId: null,
    });
    superAdmin = await login('super@qms.test');
  });

  describe('POST /api/organizations', () => {
    it('crée le client (règles et motifs de son secteur) et son administrateur, qui se connecte avec l’accès reçu', async () => {
      const body = await createClient();
      expect(body.organization).toMatchObject({ name: 'Banque du Fleuve', sector: 'BANK' });
      expect(body.admin).toMatchObject({ email: 'admin@fleuve.gn', fullName: 'Mariama Diallo', roles: ['ADMIN'] });
      expect(body.admin.organizationId).toBe(body.organization.id);
      expect(body.admin.agencyId).toBeNull();
      expect(JSON.stringify(body)).not.toMatch(/passwordHash|argon2/);
      const reasons = await getDb(app).select().from(rejectReasons).where(eq(rejectReasons.organizationId, body.organization.id));
      expect(reasons.length).toBeGreaterThan(0);

      const admin = await loginClientAdmin();
      expect((await http.get('/api/agencies').set('Cookie', admin).expect(200)).body).toEqual([]);
    });

    it('e-mail déjà pris : 409 et rien n’est créé', async () => {
      await createClient();
      const res = await postClient(http, superAdmin, newClient({ organizationName: 'Autre banque' }))
        .expect(409);
      expect(res.body.message).toMatch(/e-mail/);
      const orgs = await getDb(app).select().from(organizations);
      expect(orgs.map((o) => o.name)).toEqual(['Banque du Fleuve']);
    });

    it('valide les champs (e-mail, secteur inconnu, administrateur manquant)', async () => {
      const post = (body: Record<string, unknown>) => postClient(http, superAdmin, body);
      const bad = await post(newClient({ admin: { email: 'pas-un-email', fullName: 'A B' } })).expect(400);
      // Règles de saisie : le message dit précisément quoi corriger (e-mail, prénom et nom).
      expect(bad.body.message).toBe(
        'Indiquez une adresse e-mail valide (par exemple : prenom.nom@banque.gn). Indiquez le prénom et le nom, de 2 lettres au moins chacun (par exemple : Mariama Diallo).',
      );
      // Une erreur technique reste générique pour l'utilisateur ; le détail reste à part.
      const sector = await post(newClient({ sector: 'TELECOM' })).expect(400);
      expect(sector.body.message).not.toMatch(/sector|must be/);
      // Un message écrit pour l'utilisateur est gardé tel quel.
      const missing = await post(newClient({ admin: undefined })).expect(400);
      expect(missing.body.message).toBe('Le premier administrateur du client est requis.');
      const extra = await post({ ...newClient(), agencyCode: 'X' }).expect(400);
      expect(extra.body.message).not.toMatch(/should not exist|property/);
    });

    it('réservé au super-administrateur, et tracé dans le journal d’audit', async () => {
      const body = await createClient();
      const admin = await loginClientAdmin();
      await postClient(http, admin, newClient()).expect(403);

      const logs = await getDb(app).select().from(auditLogs).where(eq(auditLogs.action, 'organization.create'));
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({ organizationId: body.organization.id, entityId: body.organization.id });
    });
  });

  describe('GET /api/organizations', () => {
    it('liste les clients et leurs agences, du plus récent au plus ancien', async () => {
      await provisionAgency(app, 'HOSPITAL', 1);
      const body = await createClient();
      const res = await http.get('/api/organizations').set('Cookie', superAdmin).expect(200);
      expect(res.body).toHaveLength(2);
      expect(res.body[0]).toMatchObject({ id: body.organization.id, name: 'Banque du Fleuve', sector: 'BANK', agencies: [], admins: 1 });
      expect(res.body[1].sector).toBe('HOSPITAL');
    });

    it('refusé aux autres rôles', async () => {
      await createClient();
      await http.get('/api/organizations').set('Cookie', await loginClientAdmin()).expect(403);
    });
  });

  describe('POST /api/organizations/:id/agencies (par le client)', () => {
    it('l’administrateur du client crée ses agences, avec les services de son secteur et leurs guichets', async () => {
      const body = await createClient();
      const admin = await loginClientAdmin();
      const add = (agencyCode: string, agencyName: string, counterCount: number) =>
        http
          .post(`/api/organizations/${body.organization.id}/agencies`)
          .set('Cookie', admin)
          .send({ agencyCode, agencyName, counterCount })
          .expect(201);
      const res = await add('KALOUM', 'Agence de Kaloum', 4);
      await add('MATAM', 'Agence de Matam', 2);
      expect(res.body.agency).toMatchObject({ code: 'KALOUM', organizationId: body.organization.id });
      const db = getDb(app);
      const svc = await db.select().from(services).where(eq(services.agencyId, res.body.agency.id));
      expect(svc.map((s) => s.prefix).sort()).toEqual(['C', 'K', 'O', 'R']);
      expect(await db.select().from(counters).where(eq(counters.agencyId, res.body.agency.id))).toHaveLength(4);

      const list = await http.get('/api/agencies').set('Cookie', admin).expect(200);
      expect(list.body).toHaveLength(2);
      expect(await db.select().from(auditLogs).where(eq(auditLogs.action, 'agency.create'))).toHaveLength(2);

      const clients = await http.get('/api/organizations').set('Cookie', superAdmin).expect(200);
      expect(clients.body[0].agencies).toEqual(
        expect.arrayContaining([expect.objectContaining({ code: 'KALOUM', name: 'Agence de Kaloum', counters: 4 })]),
      );
    });

    it('code déjà utilisé chez ce client : 409 ; client inconnu : 404 (éditeur)', async () => {
      const body = await createClient();
      const add = (orgId: string) =>
        http
          .post(`/api/organizations/${orgId}/agencies`)
          .set('Cookie', superAdmin)
          .send({ agencyCode: 'KALOUM', agencyName: 'Agence', counterCount: 1 });
      await add(body.organization.id).expect(201);
      expect((await add(body.organization.id).expect(409)).body.message).toMatch(/code/);
      await add('01900000-0000-7000-8000-000000000000').expect(404);
      expect(await getDb(app).select().from(agencies)).toHaveLength(1);
    });

    it('valide le nombre de guichets (1 à 50)', async () => {
      const body = await createClient();
      await http
        .post(`/api/organizations/${body.organization.id}/agencies`)
        .set('Cookie', await loginClientAdmin())
        .send({ agencyCode: 'X', agencyName: 'Agence X', counterCount: 51 })
        .expect(400);
    });
  });

  it('les comptes créés sont stockés avec une empreinte argon2id, jamais renvoyée', async () => {
    await createClient();
    const [u] = await getDb(app).select().from(users).where(eq(users.email, 'admin@fleuve.gn'));
    expect(u!.passwordHash).toMatch(/^\$argon2id\$/);
  });
});
