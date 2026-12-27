import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { eq } from 'drizzle-orm';
import { createTestApp, getDb, postClient, resetDb, sessionCookie } from './helpers.js';
import { provisionAgency, type Agency } from './fixtures.js';
import { UsersService } from '../src/auth/users.service.js';
import { tickets } from '../src/db/schema.js';

const PWD = 'MotDePasse#2026';

/**
 * Règles de saisie, les mêmes partout : nom (prénom et nom, 2 lettres au moins chacun), adresse
 * e-mail valide, numéro guinéen (9 chiffres, +224 ajouté, enregistré « +224 625-45-33-44 »).
 */
describe('Règles de saisie : nom, e-mail, téléphone', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let bank: Agency;
  let superAdmin: string;
  let admin: string;
  let agent: string;

  const login = async (email: string) => sessionCookie(await http.post('/api/auth/login').send({ email, password: PWD }).expect(201));

  beforeAll(async () => {
    app = await createTestApp({ PUBLIC_URL: 'https://qms.test' });
    http = request(app.getHttpServer());
  });
  afterAll(() => app.close());

  beforeEach(async () => {
    await resetDb(getDb(app));
    const svc = app.get(UsersService);
    bank = await provisionAgency(app, 'BANK', 1);
    await svc.create({ email: 'super@r.test', fullName: 'Super Admin', password: PWD, roles: ['SUPER_ADMIN'], organizationId: null, agencyId: null });
    await svc.create({ email: 'admin@r.test', fullName: 'Kadiatou Barry', password: PWD, roles: ['ADMIN'], organizationId: bank.organization.id, agencyId: null });
    await svc.create({ email: 'agent@r.test', fullName: 'Mariama Diallo', password: PWD, roles: ['AGENT'], organizationId: bank.organization.id, agencyId: bank.agency.id });
    superAdmin = await login('super@r.test');
    admin = await login('admin@r.test');
    agent = await login('agent@r.test');
  });

  const newUser = (over: Record<string, unknown>) =>
    http.post('/api/users').set('Cookie', admin).send({ email: 'ibrahima@r.test', fullName: 'Ibrahima Sow', roles: ['AGENT'], agencyId: bank.agency.id, ...over });

  describe('nom d’une personne', () => {
    it('compte du personnel : prénom et nom exigés, lettres seulement', async () => {
      expect((await newUser({ fullName: 'Ibrahima' }).expect(400)).body.message).toMatch(/prénom et le nom.*2 lettres/);
      expect((await newUser({ fullName: 'I Sow' }).expect(400)).body.message).toMatch(/prénom et le nom/);
      expect((await newUser({ fullName: 'Agent 3' }).expect(400)).body.message).toMatch(/lettres/);
      const ok = await newUser({ fullName: '  Ibrahima   Sow ' }).expect(201);
      expect(ok.body.user?.fullName ?? ok.body.fullName).toBe('Ibrahima Sow');
    });

    it('administrateur d’un nouveau client et changement de nom dans « Mon profil »', async () => {
      const client = (fullName: string) =>
        postClient(http, superAdmin, { organizationName: 'United Bank', sector: 'BANK', admin: { email: 'gouro@uba.test', fullName } });
      expect((await client('Gouro').expect(400)).body.message).toMatch(/prénom et le nom/);
      await client('Gouro Price').expect(201);
      expect((await http.patch('/api/me').set('Cookie', agent).send({ fullName: 'Mariama' }).expect(400)).body.message).toMatch(/prénom et le nom/);
      expect((await http.patch('/api/me').set('Cookie', agent).send({ fullName: 'Mariama  Diallo Bah' }).expect(200)).body.fullName).toBe('Mariama Diallo Bah');
    });
  });

  describe('adresse e-mail', () => {
    it('refusée si ce n’est pas une adresse ; enregistrée en minuscules', async () => {
      for (const email of ['ibrahima', 'ibrahima@banque', 'ibrahima sow@r.test'])
        expect((await newUser({ email }).expect(400)).body.message).toMatch(/adresse e-mail valide/);
      const ok = await newUser({ email: ' Ibrahima.Sow@R.test ' }).expect(201);
      expect(JSON.stringify(ok.body)).toContain('ibrahima.sow@r.test');
    });
  });

  describe('téléphone guinéen', () => {
    const visit = (visitorPhone: string) =>
      http.post('/api/visits').set('Cookie', agent).send({
        agencyId: bank.agency.id,
        visitorName: 'Alpha Bah',
        visitorPhone,
        visitorEmail: 'alpha@visiteur.test',
        purpose: 'Signature du contrat',
        scheduledAt: new Date(Date.now() + 86_400_000).toISOString(),
      });

    it('avec ou sans +224, espaces ou tirets : enregistré « +224 625-45-33-44 »', async () => {
      for (const raw of ['625453344', '625-45-33-44', '+224 625 45 33 44', '00224625453344'])
        expect((await visit(raw).expect(201)).body.visitorPhone).toBe('+224 625-45-33-44');
    });

    it('autre chose qu’un numéro guinéen à 9 chiffres : refusé avec l’exemple', async () => {
      for (const raw of ['62545334', '525453344', '+33 6 12 34 56 78'])
        expect((await visit(raw).expect(400)).body.message).toMatch(/téléphone.*625-45-33-44/);
    });

    it('numéro laissé à la borne pour un ticket : même format', async () => {
      const kiosk = await http.get(`/api/agencies/${bank.agency.id}/kiosk`).expect(200);
      const serviceId = kiosk.body.services[0].id;
      const res = await http.post(`/api/agencies/${bank.agency.id}/tickets`).send({ serviceId, phone: '625 45 33 44' }).expect(201);
      const [row] = await getDb(app).select().from(tickets).where(eq(tickets.id, res.body.id));
      expect(row!.phone).toBe('+224 625-45-33-44');
      await http.post(`/api/agencies/${bank.agency.id}/tickets`).send({ serviceId, phone: '1234' }).expect(400);
    });
  });
});
