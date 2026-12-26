import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp, getDb, resetDb, sessionCookie } from './helpers.js';
import { provisionAgency, service, type Agency } from './fixtures.js';
import { UsersService } from '../src/auth/users.service.js';

const PWD = 'MotDePasse#2026';

/** L'administrateur du client ajoute ses propres services (ex. « Western Union » chez une banque). */
describe('Services ajoutés par le client', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let bank: Agency;
  let other: Agency;
  let admin: string;
  let agent: string;
  let otherAdmin: string;

  const login = async (email: string) => {
    const res = await http.post('/api/auth/login').send({ email, password: PWD }).expect(201);
    return sessionCookie(res);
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
  const create = (body: Record<string, unknown>, cookie = admin, agencyId = bank.agency.id) =>
    http.post(`/api/agencies/${agencyId}/services`).set('Cookie', cookie).send(body);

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
    await mk(other, 'admin@o.test', ['ADMIN'], false);
    [admin, agent, otherAdmin] = await Promise.all(['admin@b.test', 'agent@b.test', 'admin@o.test'].map(login));
  });

  it('ajoute un service, le place sur des guichets ; la borne le propose et le ticket porte sa lettre', async () => {
    const res = await create({
      name: { fr: 'Western Union' },
      prefix: 'w',
      icon: 'cash',
      color: '#FFCC00',
      avgServiceMinutes: 6,
      counterIds: [bank.counters[0].id],
    }).expect(201);
    expect(res.body).toMatchObject({
      prefix: 'W',
      name: { fr: 'Western Union' },
      color: '#ffcc00',
      active: true,
      agencyId: bank.agency.id,
      sortOrder: 4,
    });

    const counters = await http.get(`/api/agencies/${bank.agency.id}/counters`).set('Cookie', admin).expect(200);
    const first = counters.body.find((c: { id: string }) => c.id === bank.counters[0].id);
    expect(first.serviceIds).toContain(res.body.id);

    const kiosk = await http.get(`/api/agencies/${bank.agency.id}/kiosk`).expect(200);
    expect(kiosk.body.services.map((s: { prefix: string }) => s.prefix)).toEqual(['C', 'O', 'K', 'R', 'W']);

    const ticket = await http.post(`/api/agencies/${bank.agency.id}/tickets`).send({ serviceId: res.body.id }).expect(201);
    expect(ticket.body.number).toMatch(/^W-?0*1$/);
  });

  it('sans lettre, en propose une libre à partir du nom', async () => {
    const wu = await create({ name: { fr: 'Western Union' }, icon: 'cash', color: '#ffcc00', avgServiceMinutes: 5 }).expect(201);
    expect(wu.body.prefix).toBe('W');
    // « Change » : C est pris (Caisse) → la lettre suivante du nom encore libre
    const change = await create({ name: { fr: 'Change' }, icon: 'cash', color: '#2da44e', avgServiceMinutes: 5 }).expect(201);
    expect(change.body.prefix).toBe('H');
  });

  it('refuse une lettre déjà prise dans l’agence, avec un message clair (409)', async () => {
    const res = await create({ name: { fr: 'Change' }, prefix: 'C', icon: 'cash', color: '#2da44e', avgServiceMinutes: 5 }).expect(409);
    expect(res.body.message).toContain('La lettre C est déjà utilisée par « Caisse »');
  });

  it('contrôle la saisie : nom, pictogramme, couleur, durée, guichet de l’agence', async () => {
    const base = { name: { fr: 'Change' }, icon: 'cash', color: '#2da44e', avgServiceMinutes: 5 };
    expect((await create({ ...base, name: { fr: ' ' } }).expect(400)).body.message).toContain('nom du service');
    expect((await create({ ...base, icon: 'fusée' }).expect(400)).body.message).toContain('pictogramme');
    expect((await create({ ...base, color: 'jaune' }).expect(400)).body.message).toContain('couleur');
    expect((await create({ ...base, avgServiceMinutes: 0 }).expect(400)).body.message).toContain('durée');
    expect((await create({ ...base, prefix: '7' }).expect(400)).body.message).toContain('lettre');
    const foreign = await create({ ...base, counterIds: [other.counters[0].id] }).expect(400);
    expect(foreign.body.message).toContain('guichet');
  });

  it('réservé à l’administrateur de ce client', async () => {
    const body = { name: { fr: 'Change' }, icon: 'cash', color: '#2da44e', avgServiceMinutes: 5 };
    await create(body, otherAdmin).expect(403);
    await create(body, agent).expect(403);
    await http.post(`/api/agencies/${bank.agency.id}/services`).send(body).expect(401);
  });

  it('retire un service jamais utilisé ; un service qui a servi se désactive seulement (409)', async () => {
    const wu = await create({ name: { fr: 'Western Union' }, icon: 'cash', color: '#ffcc00', avgServiceMinutes: 5, counterIds: [bank.counters[0].id] }).expect(201);
    await http.delete(`/api/services/${wu.body.id}`).set('Cookie', otherAdmin).expect(403);
    await http.delete(`/api/services/${wu.body.id}`).set('Cookie', admin).expect(204);
    const list = await http.get(`/api/agencies/${bank.agency.id}/services`).set('Cookie', admin).expect(200);
    expect(list.body.map((s: { prefix: string }) => s.prefix)).toEqual(['C', 'O', 'K', 'R']);

    const c = service(bank, 'C');
    await http.post(`/api/agencies/${bank.agency.id}/tickets`).send({ serviceId: c.id }).expect(201);
    const used = await http.delete(`/api/services/${c.id}`).set('Cookie', admin).expect(409);
    expect(used.body.message).toContain('désactivez-le');
  });

  it('chaque ajout et retrait est inscrit au journal d’audit', async () => {
    const wu = await create({ name: { fr: 'Western Union' }, icon: 'cash', color: '#ffcc00', avgServiceMinutes: 5 }).expect(201);
    await http.delete(`/api/services/${wu.body.id}`).set('Cookie', admin).expect(204);
    const log = await http.get('/api/audit').set('Cookie', admin).expect(200);
    expect(log.body.map((a: { action: string }) => a.action)).toEqual(expect.arrayContaining(['service.create', 'service.remove']));
  });
});
