/**
 * Données de démonstration : une banque, un hôpital, une clinique, avec leurs comptes.
 * Usage : npm run db:seed -w @qms/api   (idempotent : ne fait rien si les données existent)
 */
import { NestFactory } from '@nestjs/core';
import type { Role, Sector } from '@qms/shared';
import { AppModule } from '../app.module.js';
import { UsersService } from '../auth/users.service.js';
import { OrgService } from '../org/org.service.js';

const PASSWORD = process.env.SEED_PASSWORD ?? 'Demo#2026!';

const DEMO: {
  sector: Sector;
  org: string;
  code: string;
  agency: string;
  domain: string;
  counters: number;
}[] = [
  {
    sector: 'BANK',
    org: 'Banque Démo',
    code: 'KALOUM',
    agency: 'Agence de Kaloum',
    domain: 'banque.demo',
    counters: 5,
  },
  {
    sector: 'HOSPITAL',
    org: 'Hôpital Démo',
    code: 'CENTRAL',
    agency: 'Hôpital central',
    domain: 'hopital.demo',
    counters: 6,
  },
  {
    sector: 'CLINIC',
    org: 'Clinique Démo',
    code: 'RATOMA',
    agency: 'Clinique de Ratoma',
    domain: 'clinique.demo',
    counters: 4,
  },
];

async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  const users = app.get(UsersService);
  const org = app.get(OrgService);

  if (await users.findByEmail('superadmin@qms.demo')) {
    console.log('Données de démonstration déjà présentes.');
    await app.close();
    return;
  }

  await users.create({
    email: 'superadmin@qms.demo',
    fullName: 'Super administrateur',
    password: PASSWORD,
    roles: ['SUPER_ADMIN'],
    organizationId: null,
    agencyId: null,
  });

  for (const d of DEMO) {
    const r = await org.provisionFromTemplate({
      organizationName: d.org,
      sector: d.sector,
      agencyCode: d.code,
      agencyName: d.agency,
      counterCount: d.counters,
    });
    const accounts: [string, string, Role[], boolean][] = [
      [`admin@${d.domain}`, 'Administrateur', ['ADMIN'], false],
      [`chef@${d.domain}`, "Chef d'agence", ['SUPERVISOR'], true],
      [`accueil@${d.domain}`, 'Accueil', ['RECEPTION'], true],
      [`agent1@${d.domain}`, 'Agent 1', ['AGENT'], true],
      [`agent2@${d.domain}`, 'Agent 2', ['AGENT'], true],
    ];
    for (const [email, fullName, roles, inAgency] of accounts) {
      await users.create({
        email,
        fullName,
        password: PASSWORD,
        roles,
        organizationId: r.organization.id,
        agencyId: inAgency ? r.agency.id : null,
      });
    }
    console.log(`${d.agency} (${d.sector}) : agence ${r.agency.id}`);
  }
  console.log(`\nComptes créés, mot de passe : ${PASSWORD}`);
  console.log(
    'superadmin@qms.demo, admin@…, chef@…, accueil@…, agent1@…, agent2@… (banque.demo, hopital.demo, clinique.demo)',
  );
  await app.close();
}

await main();
