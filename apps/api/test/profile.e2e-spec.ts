import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { eq } from 'drizzle-orm';
import { createTestApp, getDb, resetDb, sessionCookie } from './helpers.js';
import { provisionAgency, type Agency } from './fixtures.js';
import { UsersService } from '../src/auth/users.service.js';
import { auditLogs, sessions } from '../src/db/schema.js';

const PWD = 'MotDePasse#2026';
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

/**
 * « Mon profil » : chaque membre du personnel voit ses informations, change son nom, sa photo et
 * son mot de passe, voit les appareils où il est connecté et les déconnecte.
 */
describe('Mon profil (/api/me)', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let bank: Agency;
  let agentId: string;

  const login = async (ua = 'Navigateur A', password = PWD) =>
    sessionCookie(
      await http.post('/api/auth/login').set('User-Agent', ua).send({ email: 'agent@p.test', password }).expect(201),
    );

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
  });
  afterAll(() => app.close());

  beforeEach(async () => {
    await resetDb(getDb(app));
    bank = await provisionAgency(app, 'BANK', 1);
    agentId = (
      await app.get(UsersService).create({
        email: 'agent@p.test',
        fullName: 'Mariama Diallo',
        password: PWD,
        roles: ['AGENT'],
        organizationId: bank.organization.id,
        agencyId: bank.agency.id,
      })
    ).id;
  });

  it('montre mes informations : nom, e-mail, rôles, client et agence, photo', async () => {
    const me = await login();
    const res = await http.get('/api/me').set('Cookie', me).expect(200);
    expect(res.body).toMatchObject({
      id: agentId,
      email: 'agent@p.test',
      fullName: 'Mariama Diallo',
      roles: ['AGENT'],
      organizationName: bank.organization.name,
      agencyName: bank.agency.name,
      hasPhoto: false,
    });
    expect(res.body).not.toHaveProperty('passwordHash');
    await http.get('/api/me').expect(401);
  });

  it('je change mon nom (2 caractères au moins) ; c’est tracé', async () => {
    const me = await login();
    const res = await http.patch('/api/me').set('Cookie', me).send({ fullName: '  Mariama D. Diallo  ' }).expect(200);
    expect(res.body.fullName).toBe('Mariama D. Diallo');
    await http.patch('/api/me').set('Cookie', me).send({ fullName: 'M' }).expect(400);
    // L'e-mail et les rôles ne se changent pas ici.
    await http.patch('/api/me').set('Cookie', me).send({ email: 'autre@p.test' }).expect(400);
    await http.patch('/api/me').set('Cookie', me).send({ roles: ['ADMIN'] }).expect(400);
    const logs = await getDb(app).select().from(auditLogs).where(eq(auditLogs.action, 'profile.update'));
    expect(logs).toHaveLength(1);
  });

  it('ma langue d’interface : français par défaut, anglais au choix, gardée sur mon compte', async () => {
    const me = await login();
    expect((await http.get('/api/me').set('Cookie', me)).body.uiLanguage).toBe('fr');
    const res = await http.put('/api/me/language').set('Cookie', me).send({ language: 'en' }).expect(200);
    expect(res.body.uiLanguage).toBe('en');
    // Retrouvée depuis un autre appareil.
    const other = await login('Navigateur B');
    expect((await http.get('/api/me').set('Cookie', other)).body.uiLanguage).toBe('en');
    // Seules les langues de l’interface sont acceptées (les autres viendront plus tard).
    await http.put('/api/me/language').set('Cookie', me).send({ language: 'sus' }).expect(400);
    await http.put('/api/me/language').set('Cookie', me).send({}).expect(400);
    await http.put('/api/me/language').send({ language: 'fr' }).expect(401);
  });

  it('ma photo : envoyée, affichée dans mon profil, retirée', async () => {
    const me = await login();
    await http.put('/api/users/me/photo').set('Cookie', me).send({ image: PNG }).expect(204);
    expect((await http.get('/api/me').set('Cookie', me)).body.hasPhoto).toBe(true);
    const img = await http.get('/api/me/photo').set('Cookie', me).expect(200);
    expect(img.headers['content-type']).toBe('image/png');
    expect(img.headers['cache-control']).toMatch(/private/);
    await http.delete('/api/users/me/photo').set('Cookie', me).expect(204);
    await http.get('/api/me/photo').set('Cookie', me).expect(404);
  });

  describe('mot de passe', () => {
    it('exige le mot de passe actuel (erreur 400, pas 401 : la session reste ouverte)', async () => {
      const me = await login();
      const res = await http
        .post('/api/me/password')
        .set('Cookie', me)
        .send({ currentPassword: 'Mauvais#2026', newPassword: 'Nouveau#2026' })
        .expect(400);
      expect(res.body.message).toMatch(/actuel/i);
      await http.get('/api/me').set('Cookie', me).expect(200);
    });

    it('refuse un nouveau mot de passe trop court ou identique', async () => {
      const me = await login();
      await http.post('/api/me/password').set('Cookie', me).send({ currentPassword: PWD, newPassword: 'court' }).expect(400);
      const same = await http.post('/api/me/password').set('Cookie', me).send({ currentPassword: PWD, newPassword: PWD }).expect(400);
      expect(same.body.message).toMatch(/différent/i);
    });

    it('changé : les autres appareils sont déconnectés, celui-ci reste connecté avec une nouvelle session', async () => {
      const other = await login('Navigateur B');
      const me = await login('Navigateur A');
      const res = await http
        .post('/api/me/password')
        .set('Cookie', me)
        .send({ currentPassword: PWD, newPassword: 'Nouveau#2026' })
        .expect(204);
      const renewed = sessionCookie(res);
      expect(renewed).not.toBe(me);
      await http.get('/api/me').set('Cookie', renewed).expect(200);
      await http.get('/api/me').set('Cookie', me).expect(401);
      await http.get('/api/me').set('Cookie', other).expect(401);
      // Ancien mot de passe refusé, nouveau accepté.
      await http.post('/api/auth/login').send({ email: 'agent@p.test', password: PWD }).expect(401);
      await http.post('/api/auth/login').send({ email: 'agent@p.test', password: 'Nouveau#2026' }).expect(201);
      const logs = await getDb(app).select().from(auditLogs).where(eq(auditLogs.action, 'profile.password'));
      expect(logs).toHaveLength(1);
    });
  });

  describe('appareils connectés', () => {
    it('liste mes sessions (appareil, adresse, dernière activité), la mienne marquée, sans secret', async () => {
      await login('Navigateur B');
      const me = await login('Navigateur A');
      const res = await http.get('/api/me/sessions').set('Cookie', me).expect(200);
      expect(res.body).toHaveLength(2);
      const current = res.body.find((s: { current: boolean }) => s.current);
      expect(current.userAgent).toBe('Navigateur A');
      expect(current).toHaveProperty('lastSeenAt');
      expect(current).toHaveProperty('ip');
      // Ni le secret du cookie ni son empreinte en base.
      const stored = (await getDb(app).select().from(sessions)).map((s) => s.id);
      for (const id of stored) expect(JSON.stringify(res.body)).not.toContain(id);
      expect(JSON.stringify(res.body)).not.toContain(me.split('=')[1]);
    });

    it('déconnecte un autre appareil ; pas celui-ci (il y a « Déconnexion ») ; pas ceux des autres', async () => {
      const other = await login('Navigateur B');
      const me = await login('Navigateur A');
      const list = (await http.get('/api/me/sessions').set('Cookie', me)).body as { id: string; current: boolean }[];
      const mine = list.find((s) => s.current)!;
      const theirs = list.find((s) => !s.current)!;
      await http.delete(`/api/me/sessions/${mine.id}`).set('Cookie', me).expect(400);
      await http.delete(`/api/me/sessions/${theirs.id}`).set('Cookie', me).expect(204);
      await http.get('/api/me').set('Cookie', other).expect(401);
      await http.get('/api/me').set('Cookie', me).expect(200);

      // Un autre compte ne peut pas fermer mes sessions.
      await app.get(UsersService).create({
        email: 'autre@p.test',
        fullName: 'Autre',
        password: PWD,
        roles: ['AGENT'],
        organizationId: bank.organization.id,
        agencyId: bank.agency.id,
      });
      const intruder = sessionCookie(await http.post('/api/auth/login').send({ email: 'autre@p.test', password: PWD }));
      await http.delete(`/api/me/sessions/${mine.id}`).set('Cookie', intruder).expect(404);
      await http.get('/api/me').set('Cookie', me).expect(200);
    });

    it('« déconnecter tous les autres appareils »', async () => {
      const b = await login('Navigateur B');
      const c = await login('Navigateur C');
      const me = await login('Navigateur A');
      const res = await http.delete('/api/me/sessions').set('Cookie', me).expect(200);
      expect(res.body).toEqual({ closed: 2 });
      await http.get('/api/me').set('Cookie', b).expect(401);
      await http.get('/api/me').set('Cookie', c).expect(401);
      await http.get('/api/me').set('Cookie', me).expect(200);
    });
  });
});
