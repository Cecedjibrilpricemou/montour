import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { io, type Socket } from 'socket.io-client';
import { firstValueFrom, filter, timeout } from 'rxjs';
import { createTestApp, getDb, resetDb } from './helpers.js';
import { provisionAgency, service, type Agency } from './fixtures.js';
import { UsersService } from '../src/auth/users.service.js';
import { QueueEvents } from '../src/queue/queue-events.js';

const PWD = 'MotDePasse#2026';

describe('Équipements : appairage, signes de vie, alertes, borne verrouillée (slide 12)', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let url: string;
  let bank: Agency;
  let admin: string;
  let agent: string;
  const sockets: Socket[] = [];

  const login = async (email: string) =>
    `Bearer ${(await http.post('/api/auth/login').send({ email, password: PWD }).expect(201)).body.accessToken}`;

  const register = async (type = 'KIOSK', name = 'Borne entrée', agencyId = bank.agency.id) =>
    (await http.post(`/api/agencies/${agencyId}/devices`).set('Authorization', admin).send({ type, name }).expect(201)).body;

  beforeAll(async () => {
    app = await createTestApp();
    await app.listen(0);
    url = await app.getUrl();
    http = request(app.getHttpServer());
  });
  afterAll(async () => {
    sockets.forEach((s) => s.disconnect());
    await app.close();
  });

  beforeEach(async () => {
    await resetDb(getDb(app));
    bank = await provisionAgency(app, 'BANK', 1);
    const users = app.get(UsersService);
    const base = { password: PWD, organizationId: bank.organization.id };
    await users.create({ ...base, email: 'admin@d.test', fullName: 'Admin', roles: ['ADMIN'], agencyId: null });
    await users.create({ ...base, email: 'agent@d.test', fullName: 'Agent', roles: ['AGENT'], agencyId: bank.agency.id });
    admin = await login('admin@d.test');
    agent = await login('agent@d.test');
  });
  afterEach(() => sockets.splice(0).forEach((s) => s.disconnect()));

  it("enregistrer une borne : le jeton d'appairage n'est montré qu'une fois", async () => {
    const created = await register();
    expect(created.token).toEqual(expect.any(String));
    expect(created.token.length).toBeGreaterThanOrEqual(40);
    expect(created.device).toMatchObject({ type: 'KIOSK', name: 'Borne entrée', online: false });

    const list = await http.get(`/api/agencies/${bank.agency.id}/devices`).set('Authorization', admin).expect(200);
    expect(list.body).toHaveLength(1);
    expect(JSON.stringify(list.body)).not.toContain(created.token);
    expect(list.body[0]).not.toHaveProperty('tokenHash');
  });

  it("un agent ne peut pas enregistrer d'équipement (403)", async () => {
    await http.post(`/api/agencies/${bank.agency.id}/devices`).set('Authorization', agent).send({ type: 'KIOSK', name: 'X' }).expect(403);
  });

  it("signe de vie : l'équipement apparaît en ligne avec son état", async () => {
    const { token } = await register();
    const res = await http
      .post('/api/devices/heartbeat')
      .set('X-Device-Token', token)
      .send({ state: { printer: { paper: 'OK' }, appVersion: '0.1.0' } })
      .expect(201);
    expect(res.body.serverTime).toEqual(expect.any(String));

    const [d] = (await http.get(`/api/agencies/${bank.agency.id}/devices`).set('Authorization', admin)).body;
    expect(d).toMatchObject({ online: true, problems: [], state: { appVersion: '0.1.0' } });
  });

  it('jeton inconnu : 401', async () => {
    await http.post('/api/devices/heartbeat').set('X-Device-Token', 'inconnu').send({ state: {} }).expect(401);
    await http.post('/api/devices/heartbeat').send({ state: {} }).expect(401);
  });

  it("fin de papier : alerte immédiate à l'agence, une seule fois tant que le problème dure", async () => {
    const { token, device } = await register();
    const alert = firstValueFrom(
      app.get(QueueEvents).events$.pipe(
        filter((e) => e.type === 'device.alert'),
        timeout(2000),
      ),
    );
    await http.post('/api/devices/heartbeat').set('X-Device-Token', token).send({ state: { printer: { paper: 'OUT' } } }).expect(201);
    expect(await alert).toMatchObject({ agencyId: bank.agency.id, device: { id: device.id }, problems: ['PAPER_OUT'] });

    let repeated = false;
    const sub = app.get(QueueEvents).events$.subscribe((e) => (repeated ||= e.type === 'device.alert'));
    await http.post('/api/devices/heartbeat').set('X-Device-Token', token).send({ state: { printer: { paper: 'OUT' } } }).expect(201);
    sub.unsubscribe();
    expect(repeated).toBe(false);

    const [d] = (await http.get(`/api/agencies/${bank.agency.id}/devices`).set('Authorization', admin)).body;
    expect(d.problems).toEqual(['PAPER_OUT']);
  });

  it('équipement retiré : son jeton ne fonctionne plus', async () => {
    const { token, device } = await register();
    await http.delete(`/api/devices/${device.id}`).set('Authorization', admin).expect(200);
    await http.post('/api/devices/heartbeat').set('X-Device-Token', token).send({ state: {} }).expect(401);
  });

  describe('Borne verrouillée aux équipements enregistrés', () => {
    const lock = () => http.patch(`/api/agencies/${bank.agency.id}`).set('Authorization', admin).send({ kioskLocked: true }).expect(200);
    const take = (token?: string) => {
      const r = http.post(`/api/agencies/${bank.agency.id}/tickets`).send({ serviceId: service(bank, 'C').id });
      return token ? r.set('X-Device-Token', token) : r;
    };

    it('non verrouillée : la borne fonctionne sans jeton (installation, démonstration)', async () => {
      await take().expect(201);
    });

    it('verrouillée : sans jeton 401, avec le jeton de la borne 201', async () => {
      const { token } = await register();
      await lock();
      await take().expect(401);
      await take(token).expect(201);
    });

    it("verrouillée : le jeton d'une borne d'une autre agence est refusé (403)", async () => {
      const otherAgency = await provisionAgency(app, 'BANK', 1);
      await app.get(UsersService).create({
        email: 'admin2@d.test',
        fullName: 'Admin 2',
        password: PWD,
        roles: ['ADMIN'],
        organizationId: otherAgency.organization.id,
        agencyId: null,
      });
      const admin2 = await login('admin2@d.test');
      const foreign = (
        await http.post(`/api/agencies/${otherAgency.agency.id}/devices`).set('Authorization', admin2).send({ type: 'KIOSK', name: 'Borne B' }).expect(201)
      ).body.token;
      await lock();
      await take(foreign).expect(403);
    });

    it("verrouillée : un écran se connecte en temps réel avec son jeton, pas avec le seul identifiant d'agence", async () => {
      const { token } = await register('MAIN_DISPLAY', 'Grand écran');
      await lock();
      const ok = io(url, { auth: { deviceToken: token }, transports: ['websocket'], forceNew: true });
      const ko = io(url, { auth: { agencyId: bank.agency.id }, transports: ['websocket'], forceNew: true });
      sockets.push(ok, ko);
      await new Promise<void>((resolve, reject) => {
        ok.once('connect', () => resolve());
        ok.once('connect_error', reject);
      });
      await expect(
        new Promise<void>((resolve, reject) => {
          ko.once('connect', () => resolve());
          ko.once('connect_error', reject);
        }),
      ).rejects.toThrow();
    });
  });
});
