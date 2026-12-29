import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { eq } from 'drizzle-orm';
import { createTestApp, getDb, resetDb, sessionCookie } from './helpers.js';
import { provisionAgency, type Agency } from './fixtures.js';
import { UsersService } from '../src/auth/users.service.js';
import { agencies } from '../src/db/schema.js';

const PWD = 'MotDePasse#2026';
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

/**
 * Écran de guichet : nom (et photo) de l'agent présent, si l'agence l'a choisi.
 * Désactivé par défaut ; la photo ne quitte jamais le serveur de l'agence.
 */
describe('Agent affiché sur l’écran de guichet', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let bank: Agency;
  let agentId: string;
  let agent: string;
  let admin: string;

  const display = () =>
    http.get(`/api/agencies/${bank.agency.id}/counters/${bank.counters[0].id}/display`).expect(200);
  const setMode = (counterAgentDisplay: string) =>
    http.patch(`/api/agencies/${bank.agency.id}`).set('Cookie', admin).send({ counterAgentDisplay }).expect(200);
  const login = async (email: string) =>
    sessionCookie(await http.post('/api/auth/login').send({ email, password: PWD }).expect(201));

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
  });
  afterAll(() => app.close());

  beforeEach(async () => {
    await resetDb(getDb(app));
    bank = await provisionAgency(app, 'BANK', 1);
    const users = app.get(UsersService);
    const base = { password: PWD, organizationId: bank.organization.id };
    agentId = (await users.create({ ...base, agencyId: bank.agency.id, email: 'agent@ca.test', fullName: 'Mariama Sow Diallo', roles: ['AGENT'] })).id;
    await users.create({ ...base, agencyId: null, email: 'admin@ca.test', fullName: 'Admin', roles: ['ADMIN'] });
    agent = await login('agent@ca.test');
    admin = await login('admin@ca.test');
    await http.post(`/api/counters/${bank.counters[0].id}/open`).set('Cookie', agent).expect(201);
  });

  it('par défaut : aucun nom affiché', async () => {
    expect((await display()).body.agent).toBeNull();
  });

  it('mode « nom » : prénom et initiale du nom de famille', async () => {
    await setMode('NAME');
    expect((await display()).body.agent).toEqual({ name: 'Mariama D.', photoUrl: null });
  });

  it('mode « nom et photo » : photo envoyée par l’administrateur, servie à l’écran', async () => {
    await setMode('NAME_PHOTO');
    expect((await display()).body.agent).toEqual({ name: 'Mariama D.', photoUrl: null }); // pas encore de photo
    await http.put(`/api/users/${agentId}/photo`).set('Cookie', admin).send({ image: PNG }).expect(204);
    const { agent: shown } = (await display()).body;
    expect(shown.photoUrl).toMatch(new RegExp(`^/api/agencies/${bank.agency.id}/counters/${bank.counters[0].id}/agent-photo\\?v=\\d+$`));
    const img = await http.get(shown.photoUrl).expect(200);
    expect(img.headers['content-type']).toBe('image/png');
    expect(img.headers['cache-control']).toMatch(/no-cache/);
    expect(Buffer.from(img.body).subarray(1, 4).toString()).toBe('PNG');
  });

  it('l’agent peut envoyer sa propre photo, et la retirer', async () => {
    await setMode('NAME_PHOTO');
    await http.put('/api/users/me/photo').set('Cookie', agent).send({ image: PNG }).expect(204);
    expect((await display()).body.agent.photoUrl).not.toBeNull();
    await http.delete('/api/users/me/photo').set('Cookie', agent).expect(204);
    expect((await display()).body.agent.photoUrl).toBeNull();
  });

  it('refuse ce qui n’est pas une image JPEG, PNG ou WebP, et les images trop lourdes', async () => {
    await http.put('/api/users/me/photo').set('Cookie', agent).send({ image: 'data:image/png;base64,' + Buffer.from('<svg onload=alert(1)>').toString('base64') }).expect(400);
    await http.put('/api/users/me/photo').set('Cookie', agent).send({ image: 'data:text/html;base64,PGgxPg==' }).expect(400);
    const big = 'data:image/png;base64,' + Buffer.concat([Buffer.from(PNG.split(',')[1], 'base64'), Buffer.alloc(400_000)]).toString('base64');
    const res = await http.put('/api/users/me/photo').set('Cookie', agent).send({ image: big }).expect(400);
    expect(res.body.message).toMatch(/300 Ko/);
  });

  it('guichet fermé ou mode désactivé : plus de nom ni de photo', async () => {
    await setMode('NAME_PHOTO');
    await http.put('/api/users/me/photo').set('Cookie', agent).send({ image: PNG }).expect(204);
    const url = (await display()).body.agent.photoUrl;
    await setMode('NONE');
    await http.get(url).expect(404);
    await setMode('NAME_PHOTO');
    await http.post(`/api/counters/${bank.counters[0].id}/close`).set('Cookie', agent).expect(201);
    expect((await display()).body.agent).toBeNull();
    await http.get(url).expect(404);
  });

  it('agence verrouillée : la photo exige le jeton d’un équipement', async () => {
    await setMode('NAME_PHOTO');
    await http.put('/api/users/me/photo').set('Cookie', agent).send({ image: PNG }).expect(204);
    await getDb(app).update(agencies).set({ kioskLocked: true }).where(eq(agencies.id, bank.agency.id));
    const res = await http.get(`/api/agencies/${bank.agency.id}/counters/${bank.counters[0].id}/agent-photo`);
    expect([401, 403]).toContain(res.status);
  });

  it('un administrateur d’un autre client ne peut pas changer la photo', async () => {
    const other = await provisionAgency(app, 'HOSPITAL', 1);
    await app.get(UsersService).create({ email: 'x@ca.test', fullName: 'X', password: PWD, roles: ['ADMIN'], organizationId: other.organization.id, agencyId: null });
    await http.put(`/api/users/${agentId}/photo`).set('Cookie', await login('x@ca.test')).send({ image: PNG }).expect(403);
  });

  it('le réglage est proposé dans la liste des agences', async () => {
    await setMode('NAME');
    const list = await http.get('/api/agencies').set('Cookie', admin).expect(200);
    expect(list.body[0].counterAgentDisplay).toBe('NAME');
  });
});
