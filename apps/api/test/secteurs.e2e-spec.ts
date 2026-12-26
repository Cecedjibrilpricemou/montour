import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { eq } from 'drizzle-orm';
import { createTestApp, getDb, mailbox, PDF, postClient, resetDb, sessionCookie } from './helpers.js';
import { UsersService } from '../src/auth/users.service.js';
import { auditLogs, organizations, services } from '../src/db/schema.js';

const PWD = 'MotDePasse#2026';

/** Un secteur ajouté par l'éditeur : une école. */
const ECOLE = {
  label: 'École',
  plural: 'Écoles',
  icon: 'school',
  color: '#1B7A4B',
  services: [
    { prefix: 'I', name: 'Inscription', icon: 'file', color: '#2c55b8', avgServiceMinutes: 15 },
    { prefix: 'F', name: 'Paiement des frais', icon: 'cash', color: '#8a6a00', avgServiceMinutes: 5 },
  ],
  documents: [
    { label: 'Autorisation d’ouverture', hint: 'Délivrée par le ministère.', required: true },
    { label: 'Liste des sites', hint: '', required: false },
  ],
  multiStepJourney: false,
  priorities: ['ELDERLY', 'DISABLED'],
};

/**
 * Secteurs d'activité gérés par l'éditeur (Paramètres → Secteurs) : banque, hôpital et clinique
 * sont fournis, d'autres s'ajoutent (école…) avec leurs services, leurs règles et leurs pièces.
 */
describe('Secteurs d’activité', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let superAdmin: string;

  const login = async (email: string) =>
    sessionCookie(await http.post('/api/auth/login').send({ email, password: PWD }).expect(201));
  const list = async () => (await http.get('/api/sectors').set('Cookie', superAdmin).expect(200)).body as Array<Record<string, unknown>>;
  const addSector = (body: Record<string, unknown> = ECOLE) => http.post('/api/sectors').set('Cookie', superAdmin).send(body);
  const client = (sector: string, files?: Record<string, Buffer>) =>
    postClient(http, superAdmin, {
      organizationName: `Client ${sector}`,
      sector,
      admin: { email: `admin@${sector.toLowerCase()}.gn`, fullName: 'Aïssatou Bah' },
    }, files);

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
  });
  afterAll(() => app.close());
  beforeEach(async () => {
    await resetDb(getDb(app));
    mailbox(app).sent = [];
    const users = app.get(UsersService);
    await users.create({ email: 'super@qms.test', fullName: 'Super', password: PWD, roles: ['SUPER_ADMIN'], organizationId: null, agencyId: null });
    await users.create({ email: 'admin@client.test', fullName: 'Admin', password: PWD, roles: ['ADMIN'], organizationId: null, agencyId: null });
    superAdmin = await login('super@qms.test');
  });

  it('fournis : banque, hôpital, clinique, avec leurs services, leurs pièces et le nombre de clients', async () => {
    const sectors = await list();
    expect(sectors.map((s) => s.code)).toEqual(['BANK', 'HOSPITAL', 'CLINIC']);
    expect(sectors[0]).toMatchObject({ label: 'Banque', plural: 'Banques', icon: 'bank', color: '#0f6e8c', active: true, builtIn: true, clients: 0 });
    expect((sectors[0]!.services as unknown[]).length).toBe(4);
    expect((sectors[0]!.documents as Array<{ code: string }>).map((d) => d.code)).toContain('AGREMENT_BCRG');
    expect(sectors[1]).toMatchObject({ multiStepJourney: true });
  });

  it('réservé au super-administrateur', async () => {
    const admin = await login('admin@client.test');
    await http.get('/api/sectors').set('Cookie', admin).expect(403);
    await http.post('/api/sectors').set('Cookie', admin).send(ECOLE).expect(403);
  });

  it('ajouter une école : code tiré du nom, pièces codées, tracé au journal ; listée après les secteurs fournis', async () => {
    const res = await addSector().expect(201);
    expect(res.body).toMatchObject({
      code: 'ECOLE',
      label: 'École',
      plural: 'Écoles',
      icon: 'school',
      color: '#1b7a4b',
      builtIn: false,
      active: true,
      multiStepJourney: false,
      priorities: ['NORMAL', 'ELDERLY', 'DISABLED'],
    });
    expect(res.body.services[0]).toEqual({ prefix: 'I', name: { fr: 'Inscription' }, icon: 'file', color: '#2c55b8', avgServiceMinutes: 15 });
    expect(res.body.documents.map((d: { code: string }) => d.code)).toEqual(['AUTORISATION_D_OUVERTURE', 'LISTE_DES_SITES']);
    expect((await list()).map((s) => s.code)).toEqual(['BANK', 'HOSPITAL', 'CLINIC', 'ECOLE']);
    const [log] = await getDb(app).select().from(auditLogs).where(eq(auditLogs.action, 'sector.create'));
    expect(log).toMatchObject({ entity: 'sector', entityId: 'ECOLE' });
  });

  it('un client de ce secteur : ses pièces sont exigées, ses agences reçoivent les services de l’école', async () => {
    await addSector().expect(201);
    const refused = await client('ECOLE', {}).expect(400);
    expect(refused.body.message).toMatch(/1 pièce obligatoire manque : Autorisation d’ouverture/);
    const created = await client('ECOLE', { AUTORISATION_D_OUVERTURE: PDF }).expect(201);
    const id = created.body.organization.id as string;
    const [org] = await getDb(app).select().from(organizations).where(eq(organizations.id, id));
    expect(org).toMatchObject({ sector: 'ECOLE' });
    expect(org!.rules.priorities).toEqual(['NORMAL', 'ELDERLY', 'DISABLED']);
    const agency = await http.post(`/api/organizations/${id}/agencies`).set('Cookie', superAdmin)
      .send({ agencyCode: 'KIPE', agencyName: 'Campus de Kipé', counterCount: 2 }).expect(201);
    const created2 = await getDb(app).select().from(services).where(eq(services.agencyId, agency.body.agency.id));
    expect(created2.map((s) => s.prefix).sort()).toEqual(['F', 'I']);
    expect((await list()).find((s) => s.code === 'ECOLE')).toMatchObject({ clients: 1 });
  });

  it('saisie refusée avec un message clair', async () => {
    await addSector().expect(201);
    expect((await addSector().expect(409)).body.message).toMatch(/secteur « École » existe déjà/);
    const bad = async (over: Record<string, unknown>, pattern: RegExp) => {
      const res = await addSector({ ...ECOLE, label: 'Mairie', plural: 'Mairies', ...over }).expect(400);
      expect(String(res.body.message)).toMatch(pattern);
    };
    await bad({ color: 'vert' }, /couleur.*#RRGGBB/i);
    await bad({ icon: 'fusée' }, /pictogramme/i);
    await bad({ services: [] }, /au moins un service/i);
    await bad({ services: [ECOLE.services[0], { ...ECOLE.services[1], prefix: 'I' }] }, /lettre I .*deux services/i);
    await bad({ services: [{ ...ECOLE.services[0], prefix: 'ii' }] }, /lettre majuscule/i);
    await bad({ documents: [ECOLE.documents[0], ECOLE.documents[0]] }, /deux fois/i);
    await bad({ label: '!!' }, /nom du secteur/i);
  });

  it('modifier un secteur fourni : une pièce ajoutée est exigée des nouveaux clients', async () => {
    const [bank] = await list();
    const documents = [...(bank!.documents as object[]), { label: 'Attestation d’assurance', hint: 'En cours de validité.', required: true }];
    const res = await http.patch('/api/sectors/BANK').set('Cookie', superAdmin).send({ documents, color: '#004b87' }).expect(200);
    expect(res.body).toMatchObject({ code: 'BANK', color: '#004b87', label: 'Banque' });
    const refused = await client('BANK').expect(400);
    expect(refused.body.message).toMatch(/Attestation d’assurance/);
    const [log] = await getDb(app).select().from(auditLogs).where(eq(auditLogs.action, 'sector.update'));
    expect(log).toMatchObject({ entityId: 'BANK' });
  });

  it('désactivé : plus proposé à la création, toujours listé ; réactivable', async () => {
    await http.patch('/api/sectors/CLINIC').set('Cookie', superAdmin).send({ active: false }).expect(200);
    expect((await list()).find((s) => s.code === 'CLINIC')).toMatchObject({ active: false });
    expect((await client('CLINIC').expect(400)).body.message).toMatch(/secteur d’activité n’est pas proposé/i);
    await http.patch('/api/sectors/CLINIC').set('Cookie', superAdmin).send({ active: true }).expect(200);
    await client('CLINIC').expect(201);
  });

  it('supprimer : seulement un secteur ajouté et sans client', async () => {
    await addSector().expect(201);
    await client('ECOLE', { AUTORISATION_D_OUVERTURE: PDF }).expect(201);
    expect((await http.delete('/api/sectors/ECOLE').set('Cookie', superAdmin).expect(409)).body.message).toMatch(/1 client/);
    expect((await http.delete('/api/sectors/BANK').set('Cookie', superAdmin).expect(400)).body.message).toMatch(/fourni avec la plateforme/);
    await addSector({ ...ECOLE, label: 'Mairie', plural: 'Mairies' }).expect(201);
    await http.delete('/api/sectors/MAIRIE').set('Cookie', superAdmin).expect(204);
    await http.patch('/api/sectors/MAIRIE').set('Cookie', superAdmin).send({ active: true }).expect(404);
  });
});
