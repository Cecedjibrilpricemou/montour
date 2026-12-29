import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { eq } from 'drizzle-orm';
import { createTestApp, getDb, resetDb, sessionCookie, mailbox, mailedPassword } from './helpers.js';
import { provisionAgency, type Agency } from './fixtures.js';
import { UsersService } from '../src/auth/users.service.js';
import { sessions } from '../src/db/schema.js';

const PWD = 'MotDePasse#2026';

/**
 * Sessions du personnel : enregistrées en base, portées par un cookie HttpOnly.
 * Le navigateur ne voit jamais de jeton ; une session se révoque immédiatement.
 */
describe('Sessions du personnel (cookie + base de données)', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let bank: Agency;
  let agentId: string;

  const login = async (email = 'agent@s.test', password = PWD) =>
    http.post('/api/auth/login').send({ email, password }).expect(201);

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
  });
  afterAll(() => app.close());

  beforeEach(async () => {
    await resetDb(getDb(app));
    bank = await provisionAgency(app, 'BANK', 1);
    const users = app.get(UsersService);
    const base = { password: PWD, organizationId: bank.organization.id, agencyId: bank.agency.id };
    agentId = (await users.create({ ...base, email: 'agent@s.test', fullName: 'Agent', roles: ['AGENT'] })).id;
    await users.create({ ...base, email: 'admin@s.test', fullName: 'Admin', roles: ['ADMIN'], agencyId: null });
  });

  it('la connexion pose un cookie HttpOnly, SameSite=Strict, sans jeton lisible par la page', async () => {
    const res = await login();
    const raw = (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('qms_session='))!;
    expect(raw).toMatch(/HttpOnly/i);
    expect(raw).toMatch(/SameSite=Strict/i);
    expect(raw).toMatch(/Path=\//i);
    expect(raw).toMatch(/Max-Age=43200/); // 12 h par défaut
    expect(raw).not.toMatch(/Secure/i); // HTTP simple en développement
    expect(res.body.user).toMatchObject({ email: 'agent@s.test', roles: ['AGENT'] });
    expect(JSON.stringify(res.body)).not.toContain(sessionCookie(res).split('=')[1]);
  });

  it('la session est en base sous forme d’empreinte : le cookie volé dans une sauvegarde ne sert à rien', async () => {
    const cookie = sessionCookie(await login());
    const token = cookie.split('=')[1];
    const rows = await getDb(app).select().from(sessions);
    expect(rows).toHaveLength(1);
    expect(rows[0].userId).toBe(agentId);
    expect(rows[0].id).not.toBe(token);
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  it('le cookie donne accès ; sans cookie ou avec un faux : 401', async () => {
    const cookie = sessionCookie(await login());
    const me = await http.get('/api/auth/me').set('Cookie', cookie).expect(200);
    expect(me.body).toMatchObject({ id: agentId, email: 'agent@s.test' });
    await http.get('/api/auth/me').expect(401);
    await http.get('/api/auth/me').set('Cookie', 'qms_session=faux').expect(401);
  });

  it('déconnexion : la session est supprimée en base et le cookie effacé', async () => {
    const cookie = sessionCookie(await login());
    const res = await http.post('/api/auth/logout').set('Cookie', cookie).expect(204);
    expect(String(res.headers['set-cookie'])).toMatch(/qms_session=;.*(Max-Age=0|Expires=Thu, 01 Jan 1970)/i);
    expect(await getDb(app).select().from(sessions)).toEqual([]);
    await http.get('/api/auth/me').set('Cookie', cookie).expect(401);
    // Se déconnecter sans session (ou deux fois) ne fait pas d'erreur.
    await http.post('/api/auth/logout').expect(204);
  });

  it('compte désactivé : toutes ses sessions tombent immédiatement', async () => {
    const agent = sessionCookie(await login());
    const other = sessionCookie(await login()); // second poste
    const admin = sessionCookie(await login('admin@s.test'));
    await http.patch(`/api/users/${agentId}`).set('Cookie', admin).send({ active: false }).expect(200);
    await http.get('/api/auth/me').set('Cookie', agent).expect(401);
    await http.get('/api/auth/me').set('Cookie', other).expect(401);
    await http.get('/api/auth/me').set('Cookie', admin).expect(200);
  });

  it('nouveau mot de passe donné par l’administrateur : les sessions de l’agent tombent', async () => {
    const agent = sessionCookie(await login());
    const admin = sessionCookie(await login('admin@s.test'));
    await http.post(`/api/users/${agentId}/reset-password`).set('Cookie', admin).expect(201);
    await http.get('/api/auth/me').set('Cookie', agent).expect(401);
    await login('agent@s.test', mailedPassword(mailbox(app).sent.at(-1)!));
  });

  it('un changement de rôle s’applique tout de suite, sans reconnexion', async () => {
    const agent = sessionCookie(await login());
    const admin = sessionCookie(await login('admin@s.test'));
    await http.get(`/api/agencies/${bank.agency.id}/dashboard`).set('Cookie', agent).expect(403);
    await http.patch(`/api/users/${agentId}`).set('Cookie', admin).send({ roles: ['SUPERVISOR'] }).expect(200);
    await http.get(`/api/agencies/${bank.agency.id}/dashboard`).set('Cookie', agent).expect(200);
  });

  it('session expirée : 401', async () => {
    const cookie = sessionCookie(await login());
    await getDb(app).update(sessions).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(sessions.userId, agentId));
    await http.get('/api/auth/me').set('Cookie', cookie).expect(401);
  });

  it('requête venue d’un autre site : refusée (protection CSRF en plus de SameSite)', async () => {
    const cookie = sessionCookie(await login());
    const open = `/api/counters/${bank.counters[0].id}/open`;
    const res = await http.post(open).set('Cookie', cookie).set('Origin', 'https://pirate.example').expect(403);
    expect(res.body.message).toMatch(/origine/i);
    await http.post('/api/auth/login').set('Origin', 'https://pirate.example').send({ email: 'agent@s.test', password: PWD }).expect(403);
    // Même origine (le navigateur l'envoie) : accepté.
    await http.post(open).set('Cookie', cookie).set('Host', 'agence.local:3004').set('Origin', 'http://agence.local:3004').expect(201);
  });

  it('les sessions expirées sont purgées de la base', async () => {
    await login();
    await login('admin@s.test');
    await getDb(app).update(sessions).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(sessions.userId, agentId));
    const { SessionsService } = await import('../src/auth/sessions.service.js');
    expect(await app.get(SessionsService).purgeExpired()).toBe(1);
    expect(await getDb(app).select().from(sessions)).toHaveLength(1);
  });
});

describe('Cookie de session en HTTPS', () => {
  it('marqué Secure quand le serveur est en HTTPS (ou derrière un proxy qui chiffre)', async () => {
    const app = await createTestApp({ COOKIE_SECURE: 'true' });
    const http = request(app.getHttpServer());
    await resetDb(getDb(app));
    const bank = await provisionAgency(app, 'BANK', 1);
    await app.get(UsersService).create({
      email: 'x@s.test', fullName: 'X', password: PWD, roles: ['AGENT'], organizationId: bank.organization.id, agencyId: bank.agency.id,
    });
    const res = await http.post('/api/auth/login').send({ email: 'x@s.test', password: PWD }).expect(201);
    expect(String(res.headers['set-cookie'])).toMatch(/Secure/);
    await app.close();
  });
});
