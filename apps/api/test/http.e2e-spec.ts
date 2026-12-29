import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp, getDb, resetDb, sessionCookie } from './helpers.js';
import { provisionAgency, service, type Agency } from './fixtures.js';
import { UsersService } from '../src/auth/users.service.js';
import type { Db } from '../src/db/db.module.js';
import { services, tickets } from '../src/db/schema.js';
import { eq } from 'drizzle-orm';

describe('API HTTP (borne, poste agent, affichage, supervision) et Swagger', () => {
  let app: INestApplication;
  let db: Db;
  let bank: Agency;
  let http: ReturnType<typeof request>;
  const password = 'MotDePasse#2026';

  const login = async (email: string) => {
    const res = await http.post('/api/auth/login').send({ email, password }).expect(201);
    return sessionCookie(res);
  };

  const newUser = (agency: Agency, email: string, roles: Parameters<UsersService['create']>[0]['roles']) =>
    app.get(UsersService).create({
      email,
      fullName: email.split('@')[0],
      password,
      roles,
      organizationId: agency.organization.id,
      agencyId: agency.agency.id,
    });

  beforeAll(async () => {
    app = await createTestApp();
    db = getDb(app);
    http = request(app.getHttpServer());
  });
  afterAll(() => app.close());

  beforeEach(async () => {
    await resetDb(db);
    bank = await provisionAgency(app, 'BANK', 2);
    await newUser(bank, 'agent1@banque.test', ['AGENT']);
    await newUser(bank, 'chef@banque.test', ['SUPERVISOR']);
  });

  describe('Santé et documentation', () => {
    it('GET /api/health : base joignable', async () => {
      const res = await http.get('/api/health').expect(200);
      expect(res.body).toMatchObject({ status: 'ok', database: 'up', mode: 'agency' });
    });

    it('Swagger décrit les routes de la borne, de l\'agent et de la supervision', async () => {
      const res = await http.get('/api/docs-json').expect(200);
      const paths = Object.keys(res.body.paths);
      for (const p of [
        '/api/auth/login',
        '/api/agencies/{agencyId}/kiosk',
        '/api/agencies/{agencyId}/tickets',
        '/api/agencies/{agencyId}/display',
        '/api/agencies/{agencyId}/queue',
        '/api/counters/{counterId}/open',
        '/api/tickets/{ticketId}/accept',
        '/api/tickets/{ticketId}/reject',
        '/api/tickets/{ticketId}/close',
        '/api/organizations',
        '/api/organizations/{organizationId}/agencies',
      ]) {
        expect(paths).toContain(p);
      }
      expect(res.body.components.securitySchemes).toHaveProperty('cookie');
      expect(res.body.components.securitySchemes).not.toHaveProperty('bearer');
    });
  });

  describe('Authentification', () => {
    it('connexion réussie : cookie de session et rôles, aucun jeton dans la réponse', async () => {
      const res = await http.post('/api/auth/login').send({ email: 'agent1@banque.test', password }).expect(201);
      expect(sessionCookie(res)).toMatch(/^qms_session=.{40,}$/);
      expect(res.body).not.toHaveProperty('accessToken');
      expect(res.body.user).toMatchObject({ roles: ['AGENT'], agencyId: bank.agency.id });
      expect(res.body.user).not.toHaveProperty('passwordHash');
    });

    it('mauvais mot de passe : 401, sans dire si le compte existe', async () => {
      const bad = await http.post('/api/auth/login').send({ email: 'agent1@banque.test', password: 'faux-faux' }).expect(401);
      const unknown = await http.post('/api/auth/login').send({ email: 'inconnu@banque.test', password }).expect(401);
      expect(bad.body.message).toBe(unknown.body.message);
    });

    it('route agent sans jeton : 401', async () => {
      await http.post(`/api/counters/${bank.counters[0].id}/open`).expect(401);
    });

    it('rôle insuffisant : un agent ne peut pas créer de client (403)', async () => {
      const token = await login('agent1@banque.test');
      await http
        .post('/api/organizations')
        .set('Cookie', token)
        .send({ organizationName: 'X', sector: 'BANK', admin: { email: 'x@x.test', fullName: 'X X' } })
        .expect(403);
    });
  });

  describe('Borne', () => {
    it('liste les services actifs de l\'agence et les priorités du secteur', async () => {
      const res = await http.get(`/api/agencies/${bank.agency.id}/kiosk`).expect(200);
      expect(res.body.services.map((s: { prefix: string }) => s.prefix)).toEqual(['C', 'O', 'K', 'R']);
      expect(res.body.priorities).toContain('VIP');
      // français et anglais seulement : les langues locales attendent leurs textes et leurs voix
      expect(res.body.languages).toEqual(['fr', 'en']);
      expect(res.body.services[0].name).toEqual({ fr: 'Caisse', en: 'Cash desk' });
    });

    it('attente par service, pour les tuiles : personnes en attente et minutes estimées', async () => {
      const caisse = service(bank, 'C');
      for (let i = 0; i < 3; i++) await http.post(`/api/agencies/${bank.agency.id}/tickets`).send({ serviceId: caisse.id }).expect(201);
      const res = await http.get(`/api/agencies/${bank.agency.id}/kiosk`).expect(200);
      const tile = (p: string) => res.body.services.find((s: { prefix: string }) => s.prefix === p);
      // aucun guichet ouvert : l'estimation compte un guichet
      expect(tile('C')).toMatchObject({ waiting: 3, estimatedWaitMinutes: 3 * caisse.avgServiceMinutes });
      expect(tile('O')).toMatchObject({ waiting: 0, estimatedWaitMinutes: 0 });
    });

    it('ticket pris en anglais : nom du service en anglais (français si le client ne l’a pas traduit)', async () => {
      const en = await http
        .post(`/api/agencies/${bank.agency.id}/tickets`)
        .send({ serviceId: service(bank, 'C').id, language: 'en' })
        .expect(201);
      expect(en.body.serviceName).toBe('Cash desk');
      const [row] = await db.select().from(tickets).where(eq(tickets.id, en.body.id));
      expect(row.language).toBe('en');
      await db.update(services).set({ name: { fr: 'Crédit' } }).where(eq(services.id, service(bank, 'K').id));
      const fr = await http
        .post(`/api/agencies/${bank.agency.id}/tickets`)
        .send({ serviceId: service(bank, 'K').id, language: 'en' })
        .expect(201);
      expect(fr.body.serviceName).toBe('Crédit');
    });

    it('prend un ticket : numéro, service, personnes devant, attente (slide 1)', async () => {
      const res = await http
        .post(`/api/agencies/${bank.agency.id}/tickets`)
        .send({ serviceId: service(bank, 'C').id, language: 'sus' })
        .expect(201);
      expect(res.body).toMatchObject({
        number: 'C-001',
        serviceName: 'Caisse',
        peopleAhead: 0,
        estimatedWaitMinutes: 0,
      });
      expect(res.body).not.toHaveProperty('phone');
    });

    it('requête invalide : 400 (priorité inconnue)', async () => {
      await http
        .post(`/api/agencies/${bank.agency.id}/tickets`)
        .send({ serviceId: service(bank, 'C').id, priority: 'ROI' })
        .expect(400);
    });
  });

  describe('Poste agent → grand écran', () => {
    it('ouvrir le guichet, recevoir le ticket, l\'accepter : il apparaît au grand écran', async () => {
      const token = await login('agent1@banque.test');
      await http.post(`/api/counters/${bank.counters[0].id}/open`).set('Cookie', token).expect(201);

      const { body: t } = await http
        .post(`/api/agencies/${bank.agency.id}/tickets`)
        .send({ serviceId: service(bank, 'C').id })
        .expect(201);

      const cur = await http.get('/api/agent/current').set('Cookie', token).expect(200);
      expect(cur.body).toMatchObject({ id: t.id, status: 'OFFERED' });

      await http.post(`/api/tickets/${t.id}/accept`).set('Cookie', token).expect(201);

      const display = await http.get(`/api/agencies/${bank.agency.id}/display`).expect(200);
      expect(display.body.recent[0]).toMatchObject({ number: 'C-001', counterLabel: 'Guichet 1', serviceName: 'Caisse' });
      expect(display.body.recent.length).toBeLessThanOrEqual(5);
    });

    it('ticket pris en anglais : l’écran reçoit la langue, le nom anglais du service et sa couleur', async () => {
      const token = await login('agent1@banque.test');
      await http.post(`/api/counters/${bank.counters[0].id}/open`).set('Cookie', token).expect(201);
      const { body: t } = await http
        .post(`/api/agencies/${bank.agency.id}/tickets`)
        .send({ serviceId: service(bank, 'C').id, language: 'en' })
        .expect(201);
      await http.post(`/api/tickets/${t.id}/accept`).set('Cookie', token).expect(201);
      const display = await http.get(`/api/agencies/${bank.agency.id}/display`).expect(200);
      expect(display.body.recent[0]).toMatchObject({
        number: 'C-001',
        language: 'en',
        serviceName: 'Cash desk',
        serviceColor: service(bank, 'C').color,
      });
      const counter = await http.get(`/api/agencies/${bank.agency.id}/counters/${bank.counters[0].id}/display`).expect(200);
      expect(counter.body.current).toMatchObject({ number: 'C-001', language: 'en', serviceName: 'Cash desk' });
    });

    it('bandeau du grand écran : nom de l’agence et personnes en attente par service', async () => {
      for (let i = 0; i < 2; i++) await http.post(`/api/agencies/${bank.agency.id}/tickets`).send({ serviceId: service(bank, 'K').id }).expect(201);
      const { body } = await http.get(`/api/agencies/${bank.agency.id}/display`).expect(200);
      expect(body.agencyName).toBe(bank.agency.name);
      expect(body.waiting.map((w: { prefix: string }) => w.prefix)).toEqual(['C', 'O', 'K', 'R']);
      expect(body.waiting.find((w: { prefix: string }) => w.prefix === 'K')).toEqual({ prefix: 'K', color: service(bank, 'K').color, count: 2 });
      expect(body.waiting.find((w: { prefix: string }) => w.prefix === 'C').count).toBe(0);
    });

    it('rejeter sans commentaire : 400', async () => {
      const token = await login('agent1@banque.test');
      await http.post(`/api/counters/${bank.counters[0].id}/open`).set('Cookie', token).expect(201);
      const { body: t } = await http
        .post(`/api/agencies/${bank.agency.id}/tickets`)
        .send({ serviceId: service(bank, 'C').id })
        .expect(201);
      await http.post(`/api/tickets/${t.id}/reject`).set('Cookie', token).send({}).expect(400);
    });
  });

  describe('Poste agent : file de ses services', () => {
    it('file par service, trois prochains dans l’ordre, servis du jour et durée moyenne', async () => {
      const token = await login('agent1@banque.test');
      let desk = await http.get('/api/agent/desk').set('Cookie', token).expect(200);
      expect(desk.body).toEqual({ queue: [], next: [], servedToday: 0, averageMinutes: null });

      await http.post(`/api/counters/${bank.counters[0].id}/open`).set('Cookie', token).expect(201);
      const take = (prefix: string) =>
        http.post(`/api/agencies/${bank.agency.id}/tickets`).send({ serviceId: service(bank, prefix).id }).expect(201);
      const { body: first } = await take('C');
      await take('K');
      await take('C');

      desk = await http.get('/api/agent/desk').set('Cookie', token).expect(200);
      expect(desk.body.queue.map((q: { prefix: string }) => q.prefix)).toEqual(['C', 'O', 'K', 'R']);
      const c = desk.body.queue.find((q: { prefix: string }) => q.prefix === 'C');
      expect(c).toMatchObject({ serviceId: service(bank, 'C').id, color: service(bank, 'C').color, waiting: 1 });
      expect(Date.parse(c.oldestAt)).not.toBeNaN();
      expect(desk.body.queue.find((q: { prefix: string }) => q.prefix === 'O')).toMatchObject({ waiting: 0, oldestAt: null });
      expect(desk.body.next.map((n: { number: string }) => n.number)).toEqual(['K-001', 'C-002']);
      expect(desk.body.next[0]).toMatchObject({ serviceId: service(bank, 'K').id, priority: 'NORMAL' });

      await http.post(`/api/tickets/${first.id}/accept`).set('Cookie', token).expect(201);
      await http.post(`/api/tickets/${first.id}/start`).set('Cookie', token).expect(201);
      await http.post(`/api/tickets/${first.id}/close`).set('Cookie', token).expect(201);
      desk = await http.get('/api/agent/desk').set('Cookie', token).expect(200);
      expect(desk.body.servedToday).toBe(1);
      expect(typeof desk.body.averageMinutes).toBe('number');
    });

    it('réservé aux agents : 403 pour le chef d’agence', async () => {
      const token = await login('chef@banque.test');
      await http.get('/api/agent/desk').set('Cookie', token).expect(403);
    });
  });

  describe('Écran de guichet (slide 6)', () => {
    it('numéro en cours au guichet, ouvert ou fermé', async () => {
      const counterId = bank.counters[0].id;
      let res = await http.get(`/api/agencies/${bank.agency.id}/counters/${counterId}/display`).expect(200);
      expect(res.body).toEqual({ label: 'Guichet 1', status: 'CLOSED', current: null, agent: null });

      const token = await login('agent1@banque.test');
      await http.post(`/api/counters/${counterId}/open`).set('Cookie', token).expect(201);
      const { body: t } = await http.post(`/api/agencies/${bank.agency.id}/tickets`).send({ serviceId: service(bank, 'C').id });
      await http.post(`/api/tickets/${t.id}/accept`).set('Cookie', token).expect(201);

      res = await http.get(`/api/agencies/${bank.agency.id}/counters/${counterId}/display`).expect(200);
      expect(res.body).toMatchObject({ label: 'Guichet 1', status: 'OPEN', current: { number: 'C-001', serviceName: 'Caisse' } });

      await http.post(`/api/tickets/${t.id}/start`).set('Cookie', token).expect(201);
      await http.post(`/api/tickets/${t.id}/close`).set('Cookie', token).expect(201);
      res = await http.get(`/api/agencies/${bank.agency.id}/counters/${counterId}/display`).expect(200);
      expect(res.body.current).toBeNull();
    });

    it("guichet d'une autre agence : 404", async () => {
      const other = await provisionAgency(app, 'BANK', 1);
      await http.get(`/api/agencies/${bank.agency.id}/counters/${other.counters[0].id}/display`).expect(404);
    });
  });

  describe('Supervision', () => {
    it('le chef d\'agence voit la file', async () => {
      const token = await login('chef@banque.test');
      await http.post(`/api/agencies/${bank.agency.id}/tickets`).send({ serviceId: service(bank, 'C').id }).expect(201);
      const res = await http.get(`/api/agencies/${bank.agency.id}/queue`).set('Cookie', token).expect(200);
      expect(res.body).toHaveLength(1);
    });

    it("un chef d'une autre banque n'a pas accès à cette agence (403)", async () => {
      const other = await provisionAgency(app, 'BANK', 1);
      await newUser(other, 'chef@autre.test', ['SUPERVISOR']);
      const token = await login('chef@autre.test');
      await http.get(`/api/agencies/${bank.agency.id}/queue`).set('Cookie', token).expect(403);
    });
  });
});
