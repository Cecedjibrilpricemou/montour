import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { eq } from 'drizzle-orm';
import { createTestApp, getDb, resetDb } from './helpers.js';
import { provisionAgency } from './fixtures.js';
import { UsersService } from '../src/auth/users.service.js';
import { agencies, auditLogs, counters, organizations, services, users } from '../src/db/schema.js';

const PWD = 'MotDePasse#2026';

/** Écran du super-administrateur : créer un client prêt à l'emploi, puis ses autres agences (slide 2). */
describe('Clients : création par le super-administrateur', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let superAdmin: string;

  const login = async (email: string, password = PWD) =>
    `Bearer ${(await http.post('/api/auth/login').send({ email, password }).expect(201)).body.accessToken}`;

  const newClient = (over: Record<string, unknown> = {}) => ({
    organizationName: 'Banque du Fleuve',
    sector: 'BANK',
    agencyCode: 'KALOUM',
    agencyName: 'Agence de Kaloum',
    counterCount: 4,
    admin: { email: 'Admin@Fleuve.gn', fullName: 'Mariama Diallo', password: PWD },
    ...over,
  });

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
  });
  afterAll(() => app.close());

  beforeEach(async () => {
    await resetDb(getDb(app));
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

  describe('POST /api/organizations/provision', () => {
    it('crée le client, sa première agence et son administrateur, qui peut se connecter aussitôt', async () => {
      const res = await http.post('/api/organizations/provision').set('Authorization', superAdmin).send(newClient()).expect(201);
      expect(res.body.organization).toMatchObject({ name: 'Banque du Fleuve', sector: 'BANK' });
      expect(res.body.agency).toMatchObject({ code: 'KALOUM', name: 'Agence de Kaloum' });
      expect(res.body.counters).toHaveLength(4);
      expect(res.body.admin).toMatchObject({ email: 'admin@fleuve.gn', fullName: 'Mariama Diallo', roles: ['ADMIN'] });
      expect(res.body.admin.organizationId).toBe(res.body.organization.id);
      expect(res.body.admin.agencyId).toBeNull();
      expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|argon2/);

      const admin = await login('admin@fleuve.gn');
      const list = await http.get('/api/agencies').set('Authorization', admin).expect(200);
      expect(list.body.map((a: { id: string }) => a.id)).toEqual([res.body.agency.id]);
    });

    it('e-mail déjà pris : 409 et rien n’est créé', async () => {
      await http.post('/api/organizations/provision').set('Authorization', superAdmin).send(newClient()).expect(201);
      const res = await http
        .post('/api/organizations/provision')
        .set('Authorization', superAdmin)
        .send(newClient({ organizationName: 'Autre banque' }))
        .expect(409);
      expect(res.body.message).toMatch(/e-mail/);
      const orgs = await getDb(app).select().from(organizations);
      expect(orgs.map((o) => o.name)).toEqual(['Banque du Fleuve']);
    });

    it('valide les champs (mot de passe court, secteur inconnu, trop de guichets)', async () => {
      const post = (body: object) => http.post('/api/organizations/provision').set('Authorization', superAdmin).send(body);
      await post(newClient({ admin: { email: 'a@b.gn', fullName: 'A B', password: 'court' } })).expect(400);
      await post(newClient({ admin: { email: 'pas-un-email', fullName: 'A B', password: PWD } })).expect(400);
      await post(newClient({ sector: 'TELECOM' })).expect(400);
      await post(newClient({ counterCount: 51 })).expect(400);
      await post(newClient({ admin: undefined })).expect(400);
    });

    it('réservé au super-administrateur, et tracé dans le journal d’audit sans mot de passe', async () => {
      const r = await http.post('/api/organizations/provision').set('Authorization', superAdmin).send(newClient()).expect(201);
      const admin = await login('admin@fleuve.gn');
      await http.post('/api/organizations/provision').set('Authorization', admin).send(newClient()).expect(403);

      const logs = await getDb(app).select().from(auditLogs).where(eq(auditLogs.action, 'organization.provision'));
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({ organizationId: r.body.organization.id, entityId: r.body.organization.id });
      expect(JSON.stringify(logs[0].data)).not.toContain(PWD);
    });
  });

  describe('GET /api/organizations', () => {
    it('liste les clients et leurs agences, du plus récent au plus ancien', async () => {
      await provisionAgency(app, 'HOSPITAL', 1);
      const r = await http.post('/api/organizations/provision').set('Authorization', superAdmin).send(newClient()).expect(201);
      const res = await http.get('/api/organizations').set('Authorization', superAdmin).expect(200);
      expect(res.body).toHaveLength(2);
      expect(res.body[0]).toMatchObject({
        id: r.body.organization.id,
        name: 'Banque du Fleuve',
        sector: 'BANK',
        agencies: [{ id: r.body.agency.id, code: 'KALOUM', name: 'Agence de Kaloum', counters: 4 }],
        admins: 1,
      });
      expect(res.body[1].sector).toBe('HOSPITAL');
    });

    it('refusé aux autres rôles', async () => {
      await http.post('/api/organizations/provision').set('Authorization', superAdmin).send(newClient()).expect(201);
      await http.get('/api/organizations').set('Authorization', await login('admin@fleuve.gn')).expect(403);
    });
  });

  describe('POST /api/organizations/:id/agencies', () => {
    it('ajoute une agence avec les services du secteur du client et ses guichets', async () => {
      const r = await http.post('/api/organizations/provision').set('Authorization', superAdmin).send(newClient()).expect(201);
      const res = await http
        .post(`/api/organizations/${r.body.organization.id}/agencies`)
        .set('Authorization', superAdmin)
        .send({ agencyCode: 'MATAM', agencyName: 'Agence de Matam', counterCount: 2 })
        .expect(201);
      expect(res.body.agency).toMatchObject({ code: 'MATAM', organizationId: r.body.organization.id });
      const db = getDb(app);
      const svc = await db.select().from(services).where(eq(services.agencyId, res.body.agency.id));
      expect(svc.map((s) => s.prefix).sort()).toEqual(['C', 'K', 'O', 'R']);
      expect(await db.select().from(counters).where(eq(counters.agencyId, res.body.agency.id))).toHaveLength(2);

      // L'administrateur du client voit les deux agences.
      const list = await http.get('/api/agencies').set('Authorization', await login('admin@fleuve.gn')).expect(200);
      expect(list.body).toHaveLength(2);
      const logs = await db.select().from(auditLogs).where(eq(auditLogs.action, 'agency.create'));
      expect(logs).toHaveLength(1);
    });

    it('code déjà utilisé chez ce client : 409 ; client inconnu : 404', async () => {
      const r = await http.post('/api/organizations/provision').set('Authorization', superAdmin).send(newClient()).expect(201);
      const add = (orgId: string) =>
        http
          .post(`/api/organizations/${orgId}/agencies`)
          .set('Authorization', superAdmin)
          .send({ agencyCode: 'KALOUM', agencyName: 'Doublon', counterCount: 1 });
      expect((await add(r.body.organization.id).expect(409)).body.message).toMatch(/code/);
      await add('01900000-0000-7000-8000-000000000000').expect(404);
      expect(await getDb(app).select().from(agencies)).toHaveLength(1);
    });
  });

  it('les comptes créés ne sont jamais renvoyés avec leur empreinte de mot de passe', async () => {
    await http.post('/api/organizations/provision').set('Authorization', superAdmin).send(newClient()).expect(201);
    const [u] = await getDb(app).select().from(users).where(eq(users.email, 'admin@fleuve.gn'));
    expect(u.passwordHash).toMatch(/^\$argon2id\$/);
  });
});
