import { users } from '../src/db/schema.js';
import { eq } from 'drizzle-orm';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { io, type Socket } from 'socket.io-client';
import { RealtimeEvent, type TicketCalledPayload } from '@qms/shared';
import { createTestApp, getDb, resetDb, sessionCookie } from './helpers.js';
import { provisionAgency, service, type Agency } from './fixtures.js';
import { UsersService } from '../src/auth/users.service.js';

/** Attend un événement, ou échoue après `ms`. */
const next = <T>(socket: Socket, event: string, ms = 2000) =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`« ${event} » non reçu en ${ms} ms`)), ms);
    socket.once(event, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });

const connected = (socket: Socket) =>
  new Promise<void>((resolve, reject) => {
    socket.once('connect', () => resolve());
    socket.once('connect_error', reject);
  });

describe('Temps réel Socket.IO (slides 3 et 6)', () => {
  let app: INestApplication;
  let url: string;
  let bank: Agency;
  let token: string;
  const sockets: Socket[] = [];
  /** `cookie` : session du personnel ; `auth` : écran (agence ou jeton d'équipement). */
  const open = (auth: Record<string, string>, cookie?: string) => {
    const s = io(url, { auth, extraHeaders: cookie ? { cookie } : {}, transports: ['websocket'], forceNew: true });
    sockets.push(s);
    return s;
  };

  beforeAll(async () => {
    app = await createTestApp();
    await app.listen(0);
    url = await app.getUrl();
  });
  afterAll(async () => {
    sockets.forEach((s) => s.disconnect());
    await app.close();
  });

  beforeEach(async () => {
    await resetDb(getDb(app));
    bank = await provisionAgency(app, 'BANK', 2);
    await app.get(UsersService).create({
      email: 'agent@rt.test',
      fullName: 'Agent RT',
      password: 'MotDePasse#2026',
      roles: ['AGENT'],
      organizationId: bank.organization.id,
      agencyId: bank.agency.id,
    });
    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'agent@rt.test', password: 'MotDePasse#2026' });
    token = sessionCookie(res);
  });

  afterEach(() => {
    sockets.splice(0).forEach((s) => s.disconnect());
  });

  it("« Une personne vous attend » arrive chez l'agent en moins de 2 s", async () => {
    const agent = open({}, token);
    await connected(agent);
    const http = request(app.getHttpServer());
    await http.post(`/api/counters/${bank.counters[0].id}/open`).set('Cookie', token).expect(201);

    const offered = next<{ number: string; phone?: string }>(agent, RealtimeEvent.TICKET_OFFERED, 2000);
    const t0 = Date.now();
    await http
      .post(`/api/agencies/${bank.agency.id}/tickets`)
      .send({ serviceId: service(bank, 'C').id, phone: '+224620000000' })
      .expect(201);
    const payload = await offered;
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(payload.number).toBe('C-001');
    expect(payload).not.toHaveProperty('phone');
  });

  it("le grand écran reçoit l'appel : numéro, guichet, service, sans donnée personnelle", async () => {
    const display = open({ agencyId: bank.agency.id });
    await connected(display);
    const http = request(app.getHttpServer());
    const auth = token;
    await http.post(`/api/counters/${bank.counters[0].id}/open`).set('Cookie', auth).expect(201);
    const { body: t } = await http
      .post(`/api/agencies/${bank.agency.id}/tickets`)
      .send({ serviceId: service(bank, 'C').id, phone: '+224620000000' })
      .expect(201);

    const called = next<TicketCalledPayload>(display, RealtimeEvent.TICKET_CALLED);
    await http.post(`/api/tickets/${t.id}/accept`).set('Cookie', auth).expect(201);
    const payload = await called;
    expect(payload).toMatchObject({ number: 'C-001', counterLabel: 'Guichet 1', serviceName: 'Caisse', callCount: 1, language: 'fr' });
    expect(Object.keys(payload).sort()).toEqual(
      ['calledAt', 'callCount', 'counterLabel', 'language', 'number', 'serviceColor', 'serviceName', 'ticketId'].sort(),
    );
  });

  it("un écran d'une autre agence ne reçoit rien", async () => {
    const other = await provisionAgency(app, 'BANK', 1);
    const display = open({ agencyId: other.agency.id });
    await connected(display);
    const http = request(app.getHttpServer());
    const auth = token;
    await http.post(`/api/counters/${bank.counters[0].id}/open`).set('Cookie', auth).expect(201);
    const { body: t } = await http.post(`/api/agencies/${bank.agency.id}/tickets`).send({ serviceId: service(bank, 'C').id });
    const called = next(display, RealtimeEvent.TICKET_CALLED, 800);
    await http.post(`/api/tickets/${t.id}/accept`).set('Cookie', auth).expect(201);
    await expect(called).rejects.toThrow(/non reçu/);
  });

  it("administrateur du client : suit l'agence choisie, pas celle d'un autre client", async () => {
    const other = await provisionAgency(app, 'BANK', 1);
    await app.get(UsersService).create({
      email: 'admin@rt.test',
      fullName: 'Admin RT',
      password: 'MotDePasse#2026',
      roles: ['ADMIN'],
      organizationId: bank.organization.id,
      agencyId: null,
    });
    const http = request(app.getHttpServer());
    const login = await http.post('/api/auth/login').send({ email: 'admin@rt.test', password: 'MotDePasse#2026' });
    const admin = open({}, sessionCookie(login));
    await connected(admin);

    const denied = await admin.emitWithAck('agency.watch', { agencyId: other.agency.id });
    expect(denied).toMatchObject({ ok: false });
    const ok = await admin.emitWithAck('agency.watch', { agencyId: bank.agency.id });
    expect(ok).toEqual({ ok: true });

    const changed = next<{ agencyId: string }>(admin, RealtimeEvent.QUEUE_CHANGED);
    await http.post(`/api/agencies/${bank.agency.id}/tickets`).send({ serviceId: service(bank, 'C').id }).expect(201);
    expect((await changed).agencyId).toBe(bank.agency.id);
  });

  it('session invalide : connexion refusée', async () => {
    const s = open({}, 'qms_session=faux');
    await expect(connected(s)).rejects.toThrow();
  });

  it('compte désactivé : sa connexion temps réel est coupée aussitôt', async () => {
    const agent = open({}, token);
    await connected(agent);
    const cut = new Promise<string>((resolve) => agent.once('disconnect', (reason) => resolve(String(reason))));
    const [u] = await getDb(app).select().from(users).where(eq(users.email, 'agent@rt.test'));
    await app.get(UsersService).update(u.id, { active: false });
    expect(await cut).toBe('io server disconnect');
  });
});
