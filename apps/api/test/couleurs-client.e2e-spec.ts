import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { eq } from 'drizzle-orm';
import { createTestApp, getDb, mailbox, mailedPassword, postClient, resetDb, sessionCookie } from './helpers.js';
import { UsersService } from '../src/auth/users.service.js';
import { auditLogs, organizations } from '../src/db/schema.js';

const PWD = 'MotDePasse#2026';

/**
 * Couleurs du client (sa charte) : choisies à la création ou plus tard par l'éditeur, elles habillent
 * automatiquement ses interfaces : espace du personnel, borne et écrans de ses agences.
 */
describe('Couleurs du client', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let superAdmin: string;

  const login = async (email: string, password = PWD) =>
    sessionCookie(await http.post('/api/auth/login').send({ email, password }).expect(201));
  const create = (over: Record<string, unknown> = {}) =>
    postClient(http, superAdmin, {
      organizationName: 'Banque du Fleuve',
      sector: 'BANK',
      admin: { email: 'admin@fleuve.gn', fullName: 'Mariama Diallo' },
      ...over,
    });
  const listed = async (id: string) =>
    (await http.get('/api/organizations').set('Cookie', superAdmin).expect(200)).body.find((c: { id: string }) => c.id === id);

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
  });
  afterAll(() => app.close());
  beforeEach(async () => {
    await resetDb(getDb(app));
    mailbox(app).sent = [];
    await app.get(UsersService).create({
      email: 'super@qms.test', fullName: 'Super', password: PWD, roles: ['SUPER_ADMIN'], organizationId: null, agencyId: null,
    });
    superAdmin = await login('super@qms.test');
  });

  it('choisies à la création : enregistrées et listées (en minuscules)', async () => {
    const res = await create({ brandColor: '#C8102E', accentColor: '#FFFFFF' }).expect(201);
    expect(await listed(res.body.organization.id)).toMatchObject({ brandColor: '#c8102e', accentColor: '#ffffff' });
  });

  it('facultatives : sans couleur, les interfaces gardent celles de la plateforme', async () => {
    const res = await create().expect(201);
    expect(await listed(res.body.organization.id)).toMatchObject({ brandColor: null, accentColor: null });
  });

  it('format invalide : 400 avec un exemple, rien n’est créé', async () => {
    const res = await create({ brandColor: 'rouge' }).expect(400);
    expect(res.body.message).toMatch(/couleur principale.*#RRGGBB/i);
    expect(await getDb(app).select().from(organizations)).toEqual([]);
    const res2 = await create({ brandColor: '#c8102e', accentColor: '#fff' }).expect(400);
    expect(res2.body.message).toMatch(/couleur secondaire.*#RRGGBB/i);
  });

  it('modifiées ensuite par l’éditeur, tracé au journal ; l’administrateur du client ne peut pas', async () => {
    const id = (await create({ brandColor: '#c8102e' }).expect(201)).body.organization.id as string;
    const res = await http.patch(`/api/organizations/${id}/brand`).set('Cookie', superAdmin)
      .send({ brandColor: '#004B87', accentColor: '#FFC72C' }).expect(200);
    expect(res.body).toEqual({ brandColor: '#004b87', accentColor: '#ffc72c' });
    const [log] = await getDb(app).select().from(auditLogs).where(eq(auditLogs.action, 'organization.brand'));
    expect(log).toMatchObject({ organizationId: id, data: { brandColor: '#004b87', accentColor: '#ffc72c' } });
    await http.patch(`/api/organizations/${id}/brand`).set('Cookie', superAdmin).send({ brandColor: null, accentColor: null }).expect(200);
    expect(await listed(id)).toMatchObject({ brandColor: null, accentColor: null });

    const admin = await login('admin@fleuve.gn', mailedPassword(mailbox(app).sent[0]!));
    await http.patch(`/api/organizations/${id}/brand`).set('Cookie', admin).send({ brandColor: '#000000' }).expect(403);
  });

  it('appliquées à l’espace du personnel du client (Mon profil) et à sa borne', async () => {
    const id = (await create({ brandColor: '#c8102e', accentColor: '#ffffff' }).expect(201)).body.organization.id as string;
    const admin = await login('admin@fleuve.gn', mailedPassword(mailbox(app).sent[0]!));
    expect((await http.get('/api/me').set('Cookie', admin).expect(200)).body.brand).toEqual({ color: '#c8102e', accent: '#ffffff' });
    expect((await http.get('/api/me').set('Cookie', superAdmin).expect(200)).body.brand).toBeNull();

    const agency = await http.post(`/api/organizations/${id}/agencies`).set('Cookie', superAdmin)
      .send({ agencyCode: 'KALOUM', agencyName: 'Agence de Kaloum', counterCount: 1 }).expect(201);
    const kiosk = await http.get(`/api/agencies/${agency.body.agency.id}/brand`).expect(200);
    expect(kiosk.body).toEqual({ color: '#c8102e', accent: '#ffffff' });
  });
});
