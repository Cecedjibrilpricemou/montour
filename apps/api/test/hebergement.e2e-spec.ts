import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { io, type Socket } from 'socket.io-client';
import { createTestApp, getDb, resetDb, sessionCookie } from './helpers.js';
import { provisionAgency, service, type Agency } from './fixtures.js';
import { UsersService } from '../src/auth/users.service.js';
import { validateEnv } from '../src/config/env.js';

const PWD = 'MotDePasse#2026';

/**
 * Plateforme hébergée sur Internet : n'importe qui peut atteindre le serveur. Les bornes et
 * écrans doivent être appairés, la prise de ticket est limitée par appareil, et l'adresse IP
 * réelle est lue derrière le proxy HTTPS (et seulement derrière lui).
 */
describe('Hébergement sur Internet', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let bank: Agency;
  let admin: string;
  const sockets: Socket[] = [];

  async function start(env: Record<string, string>) {
    app = await createTestApp(env);
    await app.listen(0);
    http = request(app.getHttpServer());
    await resetDb(getDb(app));
    bank = await provisionAgency(app, 'BANK', 1);
    await app.get(UsersService).create({
      email: 'admin@h.test',
      fullName: 'Admin',
      password: PWD,
      roles: ['ADMIN'],
      organizationId: bank.organization.id,
      agencyId: null,
    });
    admin = sessionCookie(await http.post('/api/auth/login').send({ email: 'admin@h.test', password: PWD }).expect(201));
  }
  afterEach(async () => {
    sockets.splice(0).forEach((s) => s.disconnect());
    await app?.close();
  });

  const register = async (type = 'KIOSK', name = 'Borne entrée') =>
    (await http.post(`/api/agencies/${bank.agency.id}/devices`).set('Cookie', admin).send({ type, name }).expect(201)).body
      .token as string;
  const take = (token?: string, ip?: string) => {
    const r = http.post(`/api/agencies/${bank.agency.id}/tickets`).send({ serviceId: service(bank, 'C').id });
    if (ip) r.set('X-Forwarded-For', ip);
    return token ? r.set('X-Device-Token', token) : r;
  };
  const connects = (auth: Record<string, string>) =>
    new Promise<void>((resolve, reject) => {
      const s = io(`http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}`, {
        auth,
        transports: ['websocket'],
        forceNew: true,
      });
      sockets.push(s);
      s.once('connect', () => resolve());
      s.once('connect_error', reject);
    });

  describe('KIOSK_LOCK_FORCED=true : bornes et écrans verrouillés pour toutes les agences', () => {
    it('sans jeton : borne, ticket et écran de guichet refusés (401), même si l’agence n’est pas verrouillée', async () => {
      await start({ KIOSK_LOCK_FORCED: 'true' });
      await http.get(`/api/agencies/${bank.agency.id}/kiosk`).expect(401);
      await take().expect(401);
      await http.get(`/api/agencies/${bank.agency.id}/display`).expect(401);
    });

    it('avec le jeton d’un équipement appairé : tout fonctionne', async () => {
      await start({ KIOSK_LOCK_FORCED: 'true' });
      const token = await register();
      await http.get(`/api/agencies/${bank.agency.id}/kiosk`).set('X-Device-Token', token).expect(200);
      await take(token).expect(201);
    });

    it('temps réel : un écran ne se connecte qu’avec son jeton', async () => {
      await start({ KIOSK_LOCK_FORCED: 'true' });
      const token = await register('MAIN_DISPLAY', 'Grand écran');
      await expect(connects({ agencyId: bank.agency.id })).rejects.toThrow();
      await connects({ deviceToken: token });
    });

    it('l’administrateur voit le verrouillage imposé et ne peut pas le lever', async () => {
      await start({ KIOSK_LOCK_FORCED: 'true' });
      const list = await http.get('/api/agencies').set('Cookie', admin).expect(200);
      expect(list.body[0]).toMatchObject({ kioskLocked: true, kioskLockForced: true });
      const res = await http
        .patch(`/api/agencies/${bank.agency.id}`)
        .set('Cookie', admin)
        .send({ kioskLocked: false })
        .expect(400);
      expect(res.body.message).toMatch(/internet/i);
      // Les autres réglages restent modifiables, et la réponse montre le verrouillage effectif.
      const renamed = await http
        .patch(`/api/agencies/${bank.agency.id}`)
        .set('Cookie', admin)
        .send({ name: 'Agence de Kaloum' })
        .expect(200);
      expect(renamed.body).toMatchObject({ name: 'Agence de Kaloum', kioskLocked: true, kioskLockForced: true });
    });

    it('sans la variable (réseau d’agence) : réglage par agence, comme avant', async () => {
      await start({});
      const list = await http.get('/api/agencies').set('Cookie', admin).expect(200);
      expect(list.body[0]).toMatchObject({ kioskLocked: false, kioskLockForced: false });
      await take().expect(201);
    });
  });

  describe('TICKET_RATE_LIMIT : tickets par minute et par appareil', () => {
    it('au-delà de la limite : 429 avec un message clair ; une autre borne n’est pas touchée', async () => {
      await start({ TICKET_RATE_LIMIT: '3' });
      const a = await register('KIOSK', 'Borne A');
      const b = await register('KIOSK', 'Borne B');
      for (let i = 0; i < 3; i++) await take(a).expect(201);
      const res = await take(a).expect(429);
      expect(res.body.message).toMatch(/trop de tickets/i);
      await take(b).expect(201);
    });

    it('sans jeton (agence ouverte) : limite par adresse IP', async () => {
      await start({ TICKET_RATE_LIMIT: '2' });
      await take().expect(201);
      await take().expect(201);
      await take().expect(429);
    });

    it('la limite des tickets ne bloque pas la connexion du personnel', async () => {
      await start({ TICKET_RATE_LIMIT: '1' });
      await take().expect(201);
      await take().expect(429);
      await http.post('/api/auth/login').send({ email: 'admin@h.test', password: PWD }).expect(201);
    });
  });

  describe('TRUST_PROXY : adresse réelle derrière le proxy HTTPS', () => {
    const sessionIps = async () =>
      ((await http.get('/api/me/sessions').set('Cookie', admin).expect(200)).body as { ip: string }[]).map((s) => s.ip);

    it('derrière le proxy : l’adresse transmise par le proxy est retenue (sessions, limites)', async () => {
      await start({ TRUST_PROXY: '1', TICKET_RATE_LIMIT: '1' });
      const cookie = sessionCookie(
        await http
          .post('/api/auth/login')
          .set('X-Forwarded-For', '41.223.10.20')
          .send({ email: 'admin@h.test', password: PWD })
          .expect(201),
      );
      admin = cookie;
      expect(await sessionIps()).toContain('41.223.10.20');
      // Deux postes différents derrière le proxy : chacun a sa propre limite.
      await take(undefined, '41.223.10.21').expect(201);
      await take(undefined, '41.223.10.22').expect(201);
      await take(undefined, '41.223.10.21').expect(429);
    });

    it('sans proxy déclaré : l’en-tête est ignoré (impossible de se faire passer pour une autre adresse)', async () => {
      await start({ TICKET_RATE_LIMIT: '1' });
      await http
        .post('/api/auth/login')
        .set('X-Forwarded-For', '41.223.10.20')
        .send({ email: 'admin@h.test', password: PWD })
        .expect(201);
      expect(await sessionIps()).not.toContain('41.223.10.20');
      await take(undefined, '41.223.10.21').expect(201);
      await take(undefined, '41.223.10.22').expect(429);
    });
  });

  it('variables refusées au démarrage si elles sont mal écrites', () => {
    const base = { DATABASE_URL: 'postgres://u:p@localhost:5432/db' };
    expect(() => validateEnv({ ...base, KIOSK_LOCK_FORCED: 'oui' })).toThrow(/KIOSK_LOCK_FORCED/);
    expect(() => validateEnv({ ...base, TICKET_RATE_LIMIT: '0' })).toThrow(/TICKET_RATE_LIMIT/);
    expect(() => validateEnv({ ...base, TRUST_PROXY: 'n’importe quoi' })).toThrow(/TRUST_PROXY/);
    expect(validateEnv({ ...base, TRUST_PROXY: 'loopback' }).TRUST_PROXY).toBe('loopback');
    expect(validateEnv({ ...base, TRUST_PROXY: '1' }).TRUST_PROXY).toBe('1');
  });
});
