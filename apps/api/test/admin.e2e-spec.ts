import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp, getDb, resetDb } from './helpers.js';
import { provisionAgency, service, type Agency } from './fixtures.js';
import { UsersService } from '../src/auth/users.service.js';

const PWD = 'MotDePasse#2026';

describe('Administration : utilisateurs, paramétrage, journal d’audit (slides 6, 11, 14)', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let bank: Agency;
  let other: Agency;
  let admin: string;
  let agent: string;
  let auditor: string;
  let otherAdmin: string;

  const login = async (email: string, password = PWD) => {
    const res = await http.post('/api/auth/login').send({ email, password }).expect(201);
    return `Bearer ${res.body.accessToken}`;
  };
  const mk = (a: Agency, email: string, roles: Parameters<UsersService['create']>[0]['roles'], inAgency = true) =>
    app.get(UsersService).create({
      email,
      fullName: email,
      password: PWD,
      roles,
      organizationId: a.organization.id,
      agencyId: inAgency ? a.agency.id : null,
    });

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
  });
  afterAll(() => app.close());

  beforeEach(async () => {
    await resetDb(getDb(app));
    bank = await provisionAgency(app, 'BANK', 2);
    other = await provisionAgency(app, 'BANK', 1);
    await mk(bank, 'admin@b.test', ['ADMIN'], false);
    await mk(bank, 'agent@b.test', ['AGENT']);
    await mk(bank, 'audit@b.test', ['AUDITOR'], false);
    await mk(other, 'admin@o.test', ['ADMIN'], false);
    [admin, agent, auditor, otherAdmin] = await Promise.all(
      ['admin@b.test', 'agent@b.test', 'audit@b.test', 'admin@o.test'].map((e) => login(e)),
    );
  });

  describe('Utilisateurs', () => {
    const newAgent = (agencyId: string, roles = ['AGENT']) => ({
      email: 'nouveau@b.test',
      fullName: 'Nouvel agent',
      password: PWD,
      roles,
      agencyId,
    });

    it("l'administrateur crée un agent dans son agence ; l'action est auditée", async () => {
      const res = await http.post('/api/users').set('Authorization', admin).send(newAgent(bank.agency.id)).expect(201);
      expect(res.body).toMatchObject({ email: 'nouveau@b.test', roles: ['AGENT'], organizationId: bank.organization.id });
      expect(res.body).not.toHaveProperty('passwordHash');

      const audit = await http.get('/api/audit').set('Authorization', admin).expect(200);
      expect(audit.body[0]).toMatchObject({ action: 'user.create', entity: 'user', entityId: res.body.id });
      expect(JSON.stringify(audit.body[0].data)).not.toContain(PWD);
    });

    it("ne peut pas créer de super-administrateur (403)", async () => {
      await http.post('/api/users').set('Authorization', admin).send(newAgent(bank.agency.id, ['SUPER_ADMIN'])).expect(403);
    });

    it("ne peut pas créer d'utilisateur dans l'agence d'un autre client (403)", async () => {
      await http.post('/api/users').set('Authorization', admin).send(newAgent(other.agency.id)).expect(403);
    });

    it('e-mail déjà utilisé : 409', async () => {
      await http.post('/api/users').set('Authorization', admin).send({ ...newAgent(bank.agency.id), email: 'agent@b.test' }).expect(409);
    });

    it('ne liste que les utilisateurs de son organisation', async () => {
      const res = await http.get('/api/users').set('Authorization', admin).expect(200);
      const emails = res.body.map((u: { email: string }) => u.email);
      expect(emails).toEqual(expect.arrayContaining(['admin@b.test', 'agent@b.test', 'audit@b.test']));
      expect(emails).not.toContain('admin@o.test');
      expect(res.body[0]).not.toHaveProperty('passwordHash');
    });

    it('un compte désactivé ne peut plus se connecter', async () => {
      const users = (await http.get('/api/users').set('Authorization', admin)).body;
      const target = users.find((u: { email: string }) => u.email === 'agent@b.test');
      await http.patch(`/api/users/${target.id}`).set('Authorization', admin).send({ active: false }).expect(200);
      await http.post('/api/auth/login').send({ email: 'agent@b.test', password: PWD }).expect(401);
    });

    it('réinitialisation du mot de passe', async () => {
      const users = (await http.get('/api/users').set('Authorization', admin)).body;
      const target = users.find((u: { email: string }) => u.email === 'agent@b.test');
      await http
        .post(`/api/users/${target.id}/reset-password`)
        .set('Authorization', admin)
        .send({ password: 'Nouveau#2026x' })
        .expect(201);
      await login('agent@b.test', 'Nouveau#2026x');
    });

    it("un administrateur ne modifie pas un utilisateur d'un autre client (403)", async () => {
      const users = (await http.get('/api/users').set('Authorization', admin)).body;
      const target = users.find((u: { email: string }) => u.email === 'agent@b.test');
      await http.patch(`/api/users/${target.id}`).set('Authorization', otherAdmin).send({ active: false }).expect(403);
    });

    it('un agent ne gère pas les utilisateurs (403)', async () => {
      await http.get('/api/users').set('Authorization', agent).expect(403);
    });
  });

  describe('Paramétrage des services, guichets et motifs', () => {
    it("l'agent lit les motifs de rejet et les guichets de son agence", async () => {
      const reasons = await http.get(`/api/agencies/${bank.agency.id}/reject-reasons`).set('Authorization', agent).expect(200);
      expect(reasons.body.length).toBeGreaterThan(0);
      expect(reasons.body[0]).toHaveProperty('label');

      const counters = await http.get(`/api/agencies/${bank.agency.id}/counters`).set('Authorization', agent).expect(200);
      expect(counters.body).toHaveLength(2);
      expect(counters.body[0].serviceIds).toHaveLength(4);
    });

    it('liste des agences : chacun ne voit que les siennes', async () => {
      const mine = await http.get('/api/agencies').set('Authorization', agent).expect(200);
      expect(mine.body.map((a: { id: string }) => a.id)).toEqual([bank.agency.id]);
      expect(mine.body[0]).toMatchObject({ name: bank.agency.name, kioskLocked: false, sector: 'BANK' });

      const orgAdmin = await http.get('/api/agencies').set('Authorization', admin).expect(200);
      expect(orgAdmin.body.map((a: { id: string }) => a.id)).toEqual([bank.agency.id]);

      const otherList = await http.get('/api/agencies').set('Authorization', otherAdmin).expect(200);
      expect(otherList.body.map((a: { id: string }) => a.id)).toEqual([other.agency.id]);
      await http.get('/api/agencies').expect(401);
    });

    it("le personnel lit les services de l'agence, actifs ou non, même borne verrouillée", async () => {
      await http.patch(`/api/services/${service(bank, 'K').id}`).set('Authorization', admin).send({ active: false }).expect(200);
      await http.patch(`/api/agencies/${bank.agency.id}`).set('Authorization', admin).send({ kioskLocked: true }).expect(200);
      const res = await http.get(`/api/agencies/${bank.agency.id}/services`).set('Authorization', agent).expect(200);
      expect(res.body.map((s: { prefix: string }) => s.prefix)).toEqual(['C', 'O', 'K', 'R']);
      const k = res.body.find((s: { prefix: string }) => s.prefix === 'K');
      expect(k).toMatchObject({ active: false, name: { fr: 'Crédit' }, avgServiceMinutes: expect.any(Number) });
      await http.get(`/api/agencies/${bank.agency.id}/services`).set('Authorization', otherAdmin).expect(403);
      await http.get(`/api/agencies/${bank.agency.id}/services`).expect(401);
    });

    it('modifier un service : désactivé, il disparaît de la borne', async () => {
      const k = service(bank, 'K');
      await http
        .patch(`/api/services/${k.id}`)
        .set('Authorization', admin)
        .send({ active: false, avgServiceMinutes: 30, name: { fr: 'Crédit immobilier' } })
        .expect(200);
      const kiosk = await http.get(`/api/agencies/${bank.agency.id}/kiosk`).expect(200);
      expect(kiosk.body.services.map((s: { prefix: string }) => s.prefix)).toEqual(['C', 'O', 'R']);
    });

    it('affecter des services à un guichet', async () => {
      const c = bank.counters[0];
      await http
        .put(`/api/counters/${c.id}/services`)
        .set('Authorization', admin)
        .send({ serviceIds: [service(bank, 'C').id] })
        .expect(200);
      const counters = await http.get(`/api/agencies/${bank.agency.id}/counters`).set('Authorization', admin).expect(200);
      expect(counters.body.find((x: { id: string }) => x.id === c.id).serviceIds).toEqual([service(bank, 'C').id]);
    });

    it('refuse un service d’une autre agence sur un guichet (400)', async () => {
      await http
        .put(`/api/counters/${bank.counters[0].id}/services`)
        .set('Authorization', admin)
        .send({ serviceIds: [other.services[0].id] })
        .expect(400);
    });

    it('ajouter un motif de rejet', async () => {
      await http
        .post(`/api/organizations/${bank.organization.id}/reject-reasons`)
        .set('Authorization', admin)
        .send({ label: 'Système bancaire indisponible' })
        .expect(201);
      const reasons = await http.get(`/api/agencies/${bank.agency.id}/reject-reasons`).set('Authorization', agent).expect(200);
      expect(reasons.body.map((r: { label: string }) => r.label)).toContain('Système bancaire indisponible');
    });

    it("l'administrateur d'un autre client ne modifie pas ce service (403)", async () => {
      await http.patch(`/api/services/${service(bank, 'C').id}`).set('Authorization', otherAdmin).send({ active: false }).expect(403);
    });
  });

  describe("Journal d'audit", () => {
    it("lisible par l'audit, cloisonné par client, interdit aux agents", async () => {
      await http.patch(`/api/services/${service(bank, 'C').id}`).set('Authorization', admin).send({ avgServiceMinutes: 6 }).expect(200);
      const mine = await http.get('/api/audit').set('Authorization', auditor).expect(200);
      expect(mine.body.map((a: { action: string }) => a.action)).toContain('service.update');
      const theirs = await http.get('/api/audit').set('Authorization', otherAdmin).expect(200);
      expect(theirs.body).toHaveLength(0);
      await http.get('/api/audit').set('Authorization', agent).expect(403);
    });
  });
});
