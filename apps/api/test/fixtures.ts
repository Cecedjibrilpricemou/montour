import type { INestApplication } from '@nestjs/common';
import type { Role, Sector } from '@qms/shared';
import { OrgService } from '../src/org/org.service.js';
import { newId } from '../src/db/ids.js';
import { users } from '../src/db/schema.js';
import { getDb } from './helpers.js';

export type Agency = Awaited<ReturnType<OrgService['provisionFromTemplate']>>;

export async function provisionAgency(app: INestApplication, sector: Sector = 'BANK', counterCount = 3): Promise<Agency> {
  return app.get(OrgService).provisionFromTemplate({
    organizationName: `Test ${sector}`,
    sector,
    agencyCode: `A-${newId().slice(-6)}`,
    agencyName: 'Agence de test',
    counterCount,
  });
}

export async function createUser(
  app: INestApplication,
  agency: Agency,
  roles: Role[] = ['AGENT'],
  name = 'Agent',
): Promise<string> {
  const id = newId();
  await getDb(app)
    .insert(users)
    .values({
      id,
      organizationId: agency.organization.id,
      agencyId: agency.agency.id,
      email: `${id}@test.local`,
      fullName: name,
      passwordHash: 'not-used',
      roles,
    });
  return id;
}

export const service = (agency: Agency, prefix: string) => {
  const s = agency.services.find((x) => x.prefix === prefix);
  if (!s) throw new Error(`Service ${prefix} absent du modèle`);
  return s;
};
