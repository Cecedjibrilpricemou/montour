import type { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { createTestApp, getDb, resetDb } from './helpers.js';
import { OrgService } from '../src/org/org.service.js';
import { counterServices } from '../src/db/schema.js';
import type { Db } from '../src/db/db.module.js';

describe("Paramétrage d'une agence à partir d'un modèle de secteur (slides 2 et 4)", () => {
  let app: INestApplication;
  let db: Db;
  let org: OrgService;

  beforeAll(async () => {
    app = await createTestApp();
    db = getDb(app);
    org = app.get(OrgService);
  });
  afterAll(() => app.close());
  beforeEach(() => resetDb(db));

  it('crée la banque, l\'agence, les 4 services du modèle et les guichets', async () => {
    const r = await org.provisionFromTemplate({
      organizationName: 'Banque Test',
      sector: 'BANK',
      agencyCode: 'KALOUM',
      agencyName: 'Agence Kaloum',
      counterCount: 5,
    });

    expect(r.organization.sector).toBe('BANK');
    expect(r.organization.rules.highValueThresholdGnf).toBe(30_000_000);
    expect(r.services.map((s) => s.prefix)).toEqual(['C', 'O', 'K', 'R']);
    expect(r.counters.map((c) => c.label)).toEqual(['Guichet 1', 'Guichet 2', 'Guichet 3', 'Guichet 4', 'Guichet 5']);
    expect(r.counters.every((c) => c.status === 'CLOSED')).toBe(true);
    expect(r.rejectReasons.length).toBeGreaterThan(0);
  });

  it('par défaut, chaque guichet traite tous les services', async () => {
    const r = await org.provisionFromTemplate({
      organizationName: 'Clinique Test',
      sector: 'CLINIC',
      agencyCode: 'C1',
      agencyName: 'Clinique centrale',
      counterCount: 2,
    });
    const links = await db.select().from(counterServices).where(eq(counterServices.counterId, r.counters[0].id));
    expect(links).toHaveLength(r.services.length);
  });

  it('hôpital : ticket multi-services et urgence prioritaire', async () => {
    const r = await org.provisionFromTemplate({
      organizationName: 'Hôpital Test',
      sector: 'HOSPITAL',
      agencyCode: 'H1',
      agencyName: 'Hôpital national',
      counterCount: 1,
    });
    expect(r.organization.rules.multiStepJourney).toBe(true);
    expect(r.organization.rules.priorities).toContain('EMERGENCY');
  });

  it('refuse un secteur sans modèle', async () => {
    await expect(
      org.provisionFromTemplate({
        organizationName: 'X',
        sector: 'TELECOM',
        agencyCode: 'T1',
        agencyName: 'T',
        counterCount: 1,
      }),
    ).rejects.toThrow(/secteur d’activité n’est pas proposé/i);
  });
});
