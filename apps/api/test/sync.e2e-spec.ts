import type { INestApplication } from '@nestjs/common';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { eq, isNull } from 'drizzle-orm';
import { createTestApp, getDb, resetDb, sessionCookie } from './helpers.js';
import { provisionAgency, service, type Agency } from './fixtures.js';
import { TEST_CLOUD_DB_URL } from './global-setup.js';
import { UsersService } from '../src/auth/users.service.js';
import { CounterService } from '../src/queue/counter.service.js';
import { QueueService } from '../src/queue/queue.service.js';
import { serviceDayOf } from '../src/queue/queue.service.js';
import { outbox, ticketEvents, ticketSteps, tickets, users } from '../src/db/schema.js';
import { SyncService } from '../src/sync/sync.service.js';
import { SyncSender } from '../src/sync/sync-sender.service.js';
import { SYNC_TOKEN_HEADER } from '../src/sync/sync.types.js';

const PWD = 'MotDePasse#2026';
const SYNC_TOKEN = 'jeton-de-synchronisation-de-test-0123456789abcdef';

/**
 * Synchronisation agence → cloud : deux applications complètes, chacune sur sa base.
 * Le serveur d'agence envoie sa boîte d'envoi (outbox) au serveur central, qui en tient
 * une copie pour les tableaux de bord et rapports multi-agences.
 */
describe('Synchronisation agence → cloud', () => {
  let cloud: INestApplication;
  let agency: INestApplication;
  let cloudHttp: ReturnType<typeof request>;
  let agencyHttp: ReturnType<typeof request>;
  let bank: Agency;
  let agentId: string;
  let superAdmin: string;

  const cloudDb = () => getDb(cloud);
  const agencyDb = () => getDb(agency);
  const sender = () => agency.get(SyncSender);
  const login = async (http: ReturnType<typeof request>, email: string) =>
    sessionCookie(await http.post('/api/auth/login').send({ email, password: PWD }).expect(201));

  /** Le super-administrateur du cloud autorise l'agence (jeton connu pour configurer l'agence). */
  const authorize = (a: Agency) =>
    cloud.get(SyncService).issueCredential(a.organization.id, a.agency.id, SYNC_TOKEN);

  /** Un ticket servi de bout en bout, avec un téléphone qui ne doit jamais quitter l'agence. */
  const serveOne = async () => {
    const q = agency.get(QueueService);
    const { ticket } = await q.takeTicket({
      agencyId: bank.agency.id,
      serviceId: service(bank, 'C').id,
      phone: '+224620000000',
    });
    await q.accept(ticket.id, agentId);
    await q.start(ticket.id, agentId);
    await q.close(ticket.id, agentId);
    return ticket.id;
  };

  beforeAll(async () => {
    cloud = await createTestApp({ APP_MODE: 'cloud', DATABASE_URL: TEST_CLOUD_DB_URL });
    await cloud.listen(0, '127.0.0.1');
    const { port } = cloud.getHttpServer().address() as AddressInfo;
    agency = await createTestApp({
      APP_MODE: 'agency',
      CLOUD_URL: `http://127.0.0.1:${port}`,
      SYNC_TOKEN,
    });
    cloudHttp = request(cloud.getHttpServer());
    agencyHttp = request(agency.getHttpServer());
  });
  afterAll(async () => {
    await agency.close();
    await cloud.close();
  });

  beforeEach(async () => {
    await resetDb(agencyDb());
    await resetDb(cloudDb());
    sender().resetState();
    bank = await provisionAgency(agency, 'BANK', 2);
    agentId = (
      await agency.get(UsersService).create({
        email: 'agent@agence.test',
        fullName: 'Aïssatou Bah',
        password: PWD,
        roles: ['AGENT'],
        organizationId: bank.organization.id,
        agencyId: bank.agency.id,
      })
    ).id;
    await agency.get(CounterService).open(bank.counters[0].id, agentId);
    await cloud.get(UsersService).create({
      email: 'super@cloud.test',
      fullName: 'Super',
      password: PWD,
      roles: ['SUPER_ADMIN'],
      organizationId: null,
      agencyId: null,
    });
    superAdmin = await login(cloudHttp, 'super@cloud.test');
  });

  describe('Autorisation des agences (cloud)', () => {
    it('le super-administrateur délivre un jeton de synchronisation, montré une seule fois', async () => {
      const res = await cloudHttp
        .post('/api/sync/credentials')
        .set('Cookie', superAdmin)
        .send({ organizationId: bank.organization.id, agencyId: bank.agency.id })
        .expect(201);
      expect(res.body.token).toMatch(/^[A-Za-z0-9_-]{40,}$/);
      const who = await cloudHttp
        .get('/api/sync/whoami')
        .set(SYNC_TOKEN_HEADER, res.body.token)
        .expect(200);
      expect(who.body).toEqual({ organizationId: bank.organization.id, agencyId: bank.agency.id });
      // Chaque contact compte, même sans données : une agence calme n'a pas l'air hors service.
      const list = await cloudHttp.get('/api/sync/agencies').set('Cookie', superAdmin).expect(200);
      expect(list.body[0].lastSyncAt).toEqual(expect.any(String));

      // Un nouveau jeton remplace l'ancien.
      await cloudHttp
        .post('/api/sync/credentials')
        .set('Cookie', superAdmin)
        .send({ organizationId: bank.organization.id, agencyId: bank.agency.id })
        .expect(201);
      await cloudHttp.get('/api/sync/whoami').set(SYNC_TOKEN_HEADER, res.body.token).expect(401);
    });

    it('refuse un jeton inconnu et les autres rôles', async () => {
      await cloudHttp.get('/api/sync/whoami').set(SYNC_TOKEN_HEADER, 'faux').expect(401);
      await cloudHttp.post('/api/sync/batch').set(SYNC_TOKEN_HEADER, 'faux').send({}).expect(401);
      await cloud.get(UsersService).create({
        email: 'admin@cloud.test',
        fullName: 'Admin',
        password: PWD,
        roles: ['ADMIN'],
        organizationId: null,
        agencyId: null,
      });
      await cloudHttp
        .post('/api/sync/credentials')
        .set('Cookie', await login(cloudHttp, 'admin@cloud.test'))
        .send({ organizationId: bank.organization.id, agencyId: bank.agency.id })
        .expect(403);
    });

    it('n’existe que sur le serveur central', async () => {
      await agencyHttp.post('/api/sync/batch').set(SYNC_TOKEN_HEADER, SYNC_TOKEN).send({}).expect(404);
      await agencyHttp.get('/api/sync/whoami').set(SYNC_TOKEN_HEADER, SYNC_TOKEN).expect(404);
    });
  });

  describe('Envoi depuis l’agence', () => {
    it('copie tickets, étapes et journal au cloud, sans le téléphone, et marque l’outbox', async () => {
      await authorize(bank);
      const id = await serveOne();

      const res = await sender().syncOnce();
      expect(res).toMatchObject({ ok: true });
      expect(res.sent).toBeGreaterThan(0);

      const [copy] = await cloudDb().select().from(tickets).where(eq(tickets.id, id));
      expect(copy).toMatchObject({ status: 'DONE', agencyId: bank.agency.id, agentId });
      expect(copy.phone).toBeNull();
      const [orig] = await agencyDb().select().from(tickets).where(eq(tickets.id, id));
      expect(orig.phone).toBe('+224620000000');
      expect(copy.closedAt?.toISOString()).toBe(orig.closedAt?.toISOString());

      const events = (t: typeof cloud) => getDb(t).select().from(ticketEvents).where(eq(ticketEvents.ticketId, id));
      expect((await events(cloud)).length).toBe((await events(agency)).length);
      const steps = (t: typeof cloud) => getDb(t).select().from(ticketSteps).where(eq(ticketSteps.ticketId, id));
      expect(await steps(cloud)).toEqual(await steps(agency));

      expect(await agencyDb().select().from(outbox).where(isNull(outbox.syncedAt))).toEqual([]);
    });

    it('les agents sont copiés comme fiches sans connexion possible, sans leur adresse e-mail', async () => {
      await authorize(bank);
      await serveOne();
      await sender().syncOnce();

      const [shadow] = await cloudDb().select().from(users).where(eq(users.id, agentId));
      expect(shadow).toMatchObject({ fullName: 'Aïssatou Bah', active: false, organizationId: bank.organization.id });
      expect(shadow.email).not.toBe('agent@agence.test');
      expect(shadow.email).not.toContain('agence.test');
      await cloudHttp.post('/api/auth/login').send({ email: shadow.email, password: PWD }).expect(401);
      await cloudHttp.post('/api/auth/login').send({ email: 'agent@agence.test', password: PWD }).expect(401);
    });

    it('est idempotent et suit les changements suivants', async () => {
      await authorize(bank);
      const q = agency.get(QueueService);
      const { ticket } = await q.takeTicket({ agencyId: bank.agency.id, serviceId: service(bank, 'C').id });
      await sender().syncOnce();
      let [copy] = await cloudDb().select().from(tickets).where(eq(tickets.id, ticket.id));
      expect(copy.status).toBe('OFFERED');

      await q.accept(ticket.id, agentId);
      await q.start(ticket.id, agentId);
      await sender().syncOnce();
      [copy] = await cloudDb().select().from(tickets).where(eq(tickets.id, ticket.id));
      expect(copy.status).toBe('SERVING');

      // Renvoyer les mêmes lignes ne crée aucun doublon.
      await agencyDb().update(outbox).set({ syncedAt: null });
      await sender().syncOnce();
      const events = await cloudDb().select().from(ticketEvents).where(eq(ticketEvents.ticketId, ticket.id));
      const local = await agencyDb().select().from(ticketEvents).where(eq(ticketEvents.ticketId, ticket.id));
      expect(events.length).toBe(local.length);
    });

    it('envoie par lots jusqu’à vider la boîte d’envoi', async () => {
      await authorize(bank);
      const q = agency.get(QueueService);
      for (let i = 0; i < 12; i++) {
        await q.takeTicket({ agencyId: bank.agency.id, serviceId: service(bank, 'R').id });
      }
      const res = await sender().syncOnce({ batchSize: 5 });
      expect(res.ok).toBe(true);
      expect(await agencyDb().select().from(outbox).where(isNull(outbox.syncedAt))).toEqual([]);
      expect((await cloudDb().select().from(tickets)).length).toBe(12);
    });

    it('garde les événements et compte les tentatives quand le cloud refuse ou ne répond pas', async () => {
      // Aucun jeton délivré par le cloud : refus.
      await serveOne();
      const res = await sender().syncOnce();
      expect(res.ok).toBe(false);
      expect(res.error).toMatch(/jeton de l’agence/);
      const pending = await agencyDb().select().from(outbox).where(isNull(outbox.syncedAt));
      expect(pending.length).toBeGreaterThan(0);

      await agency.get(UsersService).create({
        email: 'chef@agence.test',
        fullName: 'Chef',
        password: PWD,
        roles: ['SUPERVISOR'],
        organizationId: bank.organization.id,
        agencyId: bank.agency.id,
      });
      const status = await agencyHttp
        .get('/api/sync/status')
        .set('Cookie', await login(agencyHttp, 'chef@agence.test'))
        .expect(200);
      expect(status.body).toMatchObject({ mode: 'agency', enabled: true, pending: pending.length, lastSuccessAt: null });
      // Dit à l'agence quoi faire, sans code technique.
      expect(status.body.lastError).toMatch(/jeton de l’agence/);
      expect(status.body.lastError).not.toMatch(/401/);

      // Le cloud accepte ensuite : tout part, l'erreur s'efface.
      await authorize(bank);
      expect((await sender().syncOnce()).ok).toBe(true);
      expect(sender().status().lastError).toBeNull();
      expect(sender().status().lastSuccessAt).not.toBeNull();
    });

    it('incrémente le nombre de tentatives des lignes non envoyées', async () => {
      await serveOne();
      await sender().syncOnce();
      await sender().syncOnce();
      const rows = await agencyDb().select().from(outbox).where(isNull(outbox.syncedAt));
      expect(rows.every((r) => r.attempts === 2)).toBe(true);
    });

    it('n’envoie que l’agence autorisée par le jeton', async () => {
      const other = await provisionAgency(agency, 'BANK', 1);
      await authorize(bank);
      await agency.get(QueueService).takeTicket({ agencyId: other.agency.id, serviceId: service(other, 'C').id });
      await serveOne();
      expect((await sender().syncOnce()).ok).toBe(true);
      const copies = await cloudDb().select().from(tickets);
      expect(copies.every((t) => t.agencyId === bank.agency.id)).toBe(true);
      // Les événements de l'autre agence restent en attente.
      const pending = await agencyDb().select().from(outbox).where(isNull(outbox.syncedAt));
      expect(pending.length).toBe(1);
    });
  });

  describe('Contrôles du cloud', () => {
    it('refuse un lot dont l’agence ne correspond pas au jeton', async () => {
      const other = await provisionAgency(agency, 'BANK', 1);
      await authorize(other);
      await serveOne();
      // Le jeton est celui de « other », le lot porte sur « bank ».
      const batch = await sender().buildBatch(bank.agency.id, 50);
      const res = await cloudHttp
        .post('/api/sync/batch')
        .set(SYNC_TOKEN_HEADER, SYNC_TOKEN)
        .send(batch!.batch)
        .expect(403);
      expect(res.body.message).toMatch(/agence/i);
      expect(await cloudDb().select().from(tickets)).toEqual([]);
    });

    it('refuse un lot qui glisse un ticket d’une autre agence', async () => {
      await authorize(bank);
      const id = await serveOne();
      const built = await sender().buildBatch(bank.agency.id, 50);
      const batch = structuredClone(built!.batch) as { tickets: { agencyId: string }[] };
      batch.tickets[0].agencyId = '01900000-0000-7000-8000-000000000000';
      await cloudHttp.post('/api/sync/batch').set(SYNC_TOKEN_HEADER, SYNC_TOKEN).send(batch).expect(403);
      expect(await cloudDb().select().from(tickets).where(eq(tickets.id, id))).toEqual([]);
    });

    it('accepte un lot de plus de 100 ko (limite par défaut d’Express)', async () => {
      await authorize(bank);
      const res = await cloudHttp
        .post('/api/sync/batch')
        .set(SYNC_TOKEN_HEADER, SYNC_TOKEN)
        .send({ agency: { id: 'pas-un-uuid' }, padding: 'x'.repeat(500_000) });
      expect(res.status).toBe(400);
    });

    it('refuse un lot mal formé', async () => {
      await authorize(bank);
      await cloudHttp
        .post('/api/sync/batch')
        .set(SYNC_TOKEN_HEADER, SYNC_TOKEN)
        .send({ agency: { id: 'pas-un-uuid' } })
        .expect(400);
    });

    it('ne laisse pas une agence élever les droits d’un compte du cloud', async () => {
      await authorize(bank);
      await serveOne();
      // Un compte créé dans le cloud (mot de passe propre au cloud) avec le même identifiant.
      await cloudDb().insert(users).values({
        id: '01900000-0000-7000-8000-0000000000aa',
        email: 'lecteur@cloud.test',
        fullName: 'Lecteur',
        passwordHash: 'cloud',
        roles: ['AUDITOR'],
        organizationId: null,
      });
      const built = await sender().buildBatch(bank.agency.id, 50);
      const batch = structuredClone(built!.batch) as { users: { id: string; roles: string[] }[] };
      batch.users.push({ ...batch.users[0], id: '01900000-0000-7000-8000-0000000000aa', roles: ['ADMIN'] });
      await cloudHttp.post('/api/sync/batch').set(SYNC_TOKEN_HEADER, SYNC_TOKEN).send(batch).expect(201);
      const [u] = await cloudDb().select().from(users).where(eq(users.id, '01900000-0000-7000-8000-0000000000aa'));
      expect(u).toMatchObject({ roles: ['AUDITOR'], email: 'lecteur@cloud.test', organizationId: null });
    });

    it('le serveur central est en lecture seule pour la file : on agit depuis l’agence', async () => {
      await authorize(bank);
      await serveOne();
      await sender().syncOnce();
      const res = await cloudHttp
        .post(`/api/agencies/${bank.agency.id}/tickets`)
        .send({ serviceId: service(bank, 'C').id })
        .expect(409);
      expect(res.body.message).toMatch(/serveur central/i);
      // Les clients se créent sur le serveur de l'agence ; le cloud les reçoit par la synchronisation.
      await cloudHttp
        .post('/api/organizations')
        .set('Cookie', superAdmin)
        .send({ organizationName: 'X', sector: 'BANK', admin: { email: 'x@x.test', fullName: 'X X' } })
        .expect(409);
    });

    it('les rapports du cloud reprennent l’activité de l’agence', async () => {
      await authorize(bank);
      await serveOne();
      await serveOne();
      await sender().syncOnce();
      const day = serviceDayOf(new Date(), 'Africa/Conakry');
      const dash = await cloudHttp
        .get(`/api/agencies/${bank.agency.id}/dashboard`)
        .set('Cookie', superAdmin)
        .expect(200);
      expect(dash.body).toMatchObject({ serviceDay: day, served: 2 });
      expect(dash.body.agents).toEqual([expect.objectContaining({ agentId, fullName: 'Aïssatou Bah', served: 2 })]);

      const list = await cloudHttp.get('/api/sync/agencies').set('Cookie', superAdmin).expect(200);
      expect(list.body).toEqual([
        expect.objectContaining({ agencyId: bank.agency.id, agencyName: 'Agence de test', lastSyncAt: expect.any(String) }),
      ]);
    });
  });
});
