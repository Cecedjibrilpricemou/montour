import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { eq } from 'drizzle-orm';
import { createTestApp, getDb, mailbox, mailedPassword, resetDb, sessionCookie } from './helpers.js';
import { UsersService } from '../src/auth/users.service.js';
import { auditLogs } from '../src/db/schema.js';

const PWD = 'MotDePasse#2026';

/**
 * Dossier du client : l'éditeur coche les pièces reçues (liste proposée selon le secteur, voir
 * packages/shared/src/client-documents.ts), à la création puis au fil de leur arrivée.
 */
describe('Dossier du client : pièces à fournir', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let superAdmin: string;

  const login = async (email: string, password = PWD) =>
    sessionCookie(await http.post('/api/auth/login').send({ email, password }).expect(201));
  const client = (over: Record<string, unknown> = {}) => ({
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

  it('pièces cochées à la création : enregistrées avec leur date, visibles dans la liste des clients', async () => {
    const { organization } = (
      await http.post('/api/organizations').set('Cookie', superAdmin).send(client({ documents: ['RCCM', 'NIF', 'CONTRAT'] })).expect(201)
    ).body;
    const c = await listed(organization.id);
    expect(c.documents.map((d: { code: string }) => d.code)).toEqual(['RCCM', 'NIF', 'CONTRAT']);
    for (const d of c.documents) expect(Date.parse(d.receivedAt)).not.toBeNaN();
  });

  it('sans pièce cochée : le client est créé, son dossier est vide', async () => {
    const { organization } = (await http.post('/api/organizations').set('Cookie', superAdmin).send(client()).expect(201)).body;
    expect((await listed(organization.id)).documents).toEqual([]);
  });

  it('pièce qui n’existe pas pour ce secteur : 400, rien n’est créé', async () => {
    const res = await http
      .post('/api/organizations')
      .set('Cookie', superAdmin)
      .send(client({ documents: ['RCCM', 'AUTORISATION_SANTE'] }))
      .expect(400);
    expect(res.body.message).toContain('AUTORISATION_SANTE');
    expect((await http.get('/api/organizations').set('Cookie', superAdmin)).body).toEqual([]);
    expect(mailbox(app).sent).toEqual([]);
  });

  it('mise à jour du dossier : une pièce reçue garde sa date, une pièce retirée disparaît ; journal d’audit', async () => {
    const { organization } = (
      await http.post('/api/organizations').set('Cookie', superAdmin).send(client({ documents: ['RCCM'] })).expect(201)
    ).body;
    const before = (await listed(organization.id)).documents[0].receivedAt;
    const res = await http
      .put(`/api/organizations/${organization.id}/documents`)
      .set('Cookie', superAdmin)
      .send({ received: ['RCCM', 'STATUTS', 'AGREMENT_BCRG'] })
      .expect(200);
    expect(res.body.documents.map((d: { code: string }) => d.code)).toEqual(['RCCM', 'STATUTS', 'AGREMENT_BCRG']);
    expect(res.body.documents[0].receivedAt).toBe(before);

    await http.put(`/api/organizations/${organization.id}/documents`).set('Cookie', superAdmin).send({ received: ['STATUTS'] }).expect(200);
    expect((await listed(organization.id)).documents.map((d: { code: string }) => d.code)).toEqual(['STATUTS']);

    const audit = await getDb(app).select().from(auditLogs).where(eq(auditLogs.action, 'organization.documents'));
    expect(audit).toHaveLength(2);
    expect(audit.at(-1)!.data).toMatchObject({ received: ['STATUTS'], removed: ['RCCM', 'AGREMENT_BCRG'] });
  });

  it('mise à jour refusée : pièce inconnue (400), client introuvable (404), autre qu’un super-administrateur (403)', async () => {
    const { organization } = (await http.post('/api/organizations').set('Cookie', superAdmin).send(client()).expect(201)).body;
    await http.put(`/api/organizations/${organization.id}/documents`).set('Cookie', superAdmin).send({ received: ['XYZ'] }).expect(400);
    await http
      .put('/api/organizations/01a2b1aa-6cf7-7572-a879-f01a6b85e13d/documents')
      .set('Cookie', superAdmin)
      .send({ received: [] })
      .expect(404);
    const clientAdmin = await login('admin@fleuve.gn', mailedPassword(mailbox(app).sent.at(-1)!));
    await http.put(`/api/organizations/${organization.id}/documents`).set('Cookie', clientAdmin).send({ received: ['RCCM'] }).expect(403);
  });
});
