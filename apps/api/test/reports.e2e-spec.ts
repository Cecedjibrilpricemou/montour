import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import ExcelJS from 'exceljs';
import { createTestApp, getDb, resetDb, sessionCookie } from './helpers.js';
import { provisionAgency, service, type Agency } from './fixtures.js';
import { UsersService } from '../src/auth/users.service.js';
import { QueueService } from '../src/queue/queue.service.js';
import { CounterService } from '../src/queue/counter.service.js';
import { serviceDayOf } from '../src/queue/queue.service.js';

const PWD = 'MotDePasse#2026';

/** Lit une réponse binaire (Excel, PDF) en Buffer. */
const binary = (res: request.Response, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

describe('Tableau de bord en direct et rapports Excel / PDF (slides 6 et 18)', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let bank: Agency;
  let chef: string;
  let agentToken: string;
  let a1: string;
  let a2: string;
  const today = () => serviceDayOf(new Date(), 'Africa/Conakry');

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
  });
  afterAll(() => app.close());

  /**
   * Journée type : 4 tickets à la caisse.
   * t1 servi par l'agent 1 ; t2 rejeté par l'agent 1 puis servi par l'agent 2 ;
   * t3 absent (agent 2) ; t4 encore en attente.
   */
  beforeEach(async () => {
    await resetDb(getDb(app));
    bank = await provisionAgency(app, 'BANK', 2);
    const users = app.get(UsersService);
    const base = { password: PWD, organizationId: bank.organization.id, agencyId: bank.agency.id };
    a1 = (await users.create({ ...base, email: 'a1@r.test', fullName: 'Aïssatou Bah', roles: ['AGENT'] })).id;
    a2 = (await users.create({ ...base, email: 'a2@r.test', fullName: 'Mamadou Camara', roles: ['AGENT'] })).id;
    await users.create({ ...base, email: 'chef@r.test', fullName: 'Chef', roles: ['SUPERVISOR'] });
    chef = sessionCookie(await http.post('/api/auth/login').send({ email: 'chef@r.test', password: PWD }));
    agentToken = sessionCookie(await http.post('/api/auth/login').send({ email: 'a1@r.test', password: PWD }));

    const q = app.get(QueueService);
    const c = app.get(CounterService);
    const take = () => q.takeTicket({ agencyId: bank.agency.id, serviceId: service(bank, 'C').id });

    await c.open(bank.counters[0].id, a1);
    const t1 = (await take()).ticket;
    await q.accept(t1.id, a1);
    await q.start(t1.id, a1);
    await q.close(t1.id, a1);

    const t2 = (await take()).ticket;
    await q.reject(t2.id, a1, { comment: 'Pas mon dossier' });
    await c.close(bank.counters[0].id, a1);
    await c.open(bank.counters[1].id, a2);
    await q.accept(t2.id, a2);
    await q.start(t2.id, a2);
    await q.close(t2.id, a2);

    const t3 = (await take()).ticket;
    await q.accept(t3.id, a2);
    await q.recall(t3.id, a2);
    await q.recall(t3.id, a2);
    await q.noShow(t3.id, a2);

    await c.close(bank.counters[1].id, a2);
    await take();
  });

  describe('Tableau de bord', () => {
    it('chiffres de la journée : attente, servis, absents, guichets', async () => {
      const res = await http.get(`/api/agencies/${bank.agency.id}/dashboard`).set('Cookie', chef).expect(200);
      expect(res.body).toMatchObject({
        serviceDay: today(),
        waiting: 1,
        inService: 0,
        served: 2,
        noShow: 1,
        cancelled: 0,
        counters: { open: 0, paused: 0, closed: 2 },
      });
      expect(res.body.avgWaitMinutes).toEqual(expect.any(Number));
      expect(res.body.avgServiceMinutes).toEqual(expect.any(Number));
    });

    it('par service : en attente et servis', async () => {
      const res = await http.get(`/api/agencies/${bank.agency.id}/dashboard`).set('Cookie', chef).expect(200);
      const caisse = res.body.services.find((s: { prefix: string }) => s.prefix === 'C');
      expect(caisse).toMatchObject({ name: 'Caisse', nameEn: 'Cash desk', waiting: 1, served: 2, noShow: 1 });
      // La couleur de ligne du service, la même qu'à la borne.
      expect(caisse.color).toMatch(/^#[0-9a-f]{6}$/i);
      const credit = res.body.services.find((s: { prefix: string }) => s.prefix === 'K');
      expect(credit).toMatchObject({ waiting: 0, served: 0 });
    });

    it('rapport par agent : servis et rejets (parade aux tickets ignorés, slide 18)', async () => {
      const res = await http.get(`/api/agencies/${bank.agency.id}/dashboard`).set('Cookie', chef).expect(200);
      const byId = Object.fromEntries(res.body.agents.map((a: { agentId: string }) => [a.agentId, a]));
      expect(byId[a1]).toMatchObject({ fullName: 'Aïssatou Bah', served: 1, rejected: 1, noShow: 0 });
      expect(byId[a2]).toMatchObject({ fullName: 'Mamadou Camara', served: 1, rejected: 0, noShow: 1 });
    });

    it('accès : un agent ne voit pas le tableau de bord (403)', async () => {
      await http.get(`/api/agencies/${bank.agency.id}/dashboard`).set('Cookie', agentToken).expect(403);
    });
  });

  describe('Rapports', () => {
    const url = (q: string) => `/api/agencies/${bank.agency.id}/reports?${q}`;

    it('JSON : période, lignes par jour et service, lignes par agent', async () => {
      const res = await http.get(url(`from=${today()}&to=${today()}`)).set('Cookie', chef).expect(200);
      expect(res.body.period).toEqual({ from: today(), to: today() });
      const row = res.body.services.find((r: { prefix: string }) => r.prefix === 'C');
      expect(row).toMatchObject({ serviceDay: today(), issued: 4, served: 2, noShow: 1, cancelled: 0 });
      expect(res.body.agents).toHaveLength(2);
    });

    it('Excel : fichier .xlsx avec les feuilles Services et Agents', async () => {
      const res = await http
        .get(url(`from=${today()}&to=${today()}&format=xlsx`))
        .set('Cookie', chef)
        .buffer(true)
        .parse(binary)
        .expect(200);
      expect(res.headers['content-type']).toContain('spreadsheetml');
      expect(res.headers['content-disposition']).toContain('.xlsx');
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(res.body);
      expect(wb.worksheets.map((w) => w.name)).toEqual(['Services', 'Agents']);
      const values = wb.getWorksheet('Services')!.getSheetValues().flat().filter(Boolean);
      expect(values).toContain('Caisse');
    });

    it('PDF : document valide', async () => {
      const res = await http
        .get(url(`from=${today()}&to=${today()}&format=pdf`))
        .set('Cookie', chef)
        .buffer(true)
        .parse(binary)
        .expect(200);
      expect(res.headers['content-type']).toBe('application/pdf');
      expect(res.body.subarray(0, 5).toString()).toBe('%PDF-');
      expect(res.body.length).toBeGreaterThan(1000);
    });

    it('période invalide ou trop longue : 400', async () => {
      await http.get(url('from=2026-12-31&to=2026-12-01')).set('Cookie', chef).expect(400);
      await http.get(url('from=2025-01-01&to=2026-12-31')).set('Cookie', chef).expect(400);
      await http.get(url('from=hier&to=2026-12-01')).set('Cookie', chef).expect(400);
    });

    it("par défaut : la journée en cours", async () => {
      const res = await http.get(url('')).set('Cookie', chef).expect(200);
      expect(res.body.period).toEqual({ from: today(), to: today() });
    });
  });
});
