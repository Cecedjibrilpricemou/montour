import { BadRequestException, Injectable } from '@nestjs/common';
import { SECTOR_TEMPLATES, type Sector } from '@qms/shared';
import { InjectDb, type Db } from '../db/db.module.js';
import { newId } from '../db/ids.js';
import {
  agencies,
  counterServices,
  counters,
  organizations,
  rejectReasons,
  services,
} from '../db/schema.js';

export interface ProvisionInput {
  organizationName: string;
  sector: Sector;
  agencyCode: string;
  agencyName: string;
  counterCount: number;
}

/** Motifs de rejet proposés par défaut à l'agent ; modifiables par l'administrateur. */
export const DEFAULT_REJECT_REASONS = [
  'Mauvais service choisi',
  'Dossier ou pièce manquante',
  'Hors de mes attributions',
  'Opération impossible pour le moment',
  'Autre',
];

@Injectable()
export class OrgService {
  constructor(@InjectDb() private readonly db: Db) {}

  /**
   * Paramètre un nouveau client en une opération (objectif : moins d'un jour, slide 2) :
   * organisation, agence, services du modèle de secteur, guichets, motifs de rejet.
   */
  async provisionFromTemplate(input: ProvisionInput) {
    const template = SECTOR_TEMPLATES[input.sector];
    if (!template)
      throw new BadRequestException(
        `Aucun modèle pour le secteur ${input.sector}`,
      );

    return this.db.transaction(async (tx) => {
      const [organization] = await tx
        .insert(organizations)
        .values({
          id: newId(),
          name: input.organizationName,
          sector: input.sector,
          rules: structuredClone(template.rules),
        })
        .returning();

      const [agency] = await tx
        .insert(agencies)
        .values({
          id: newId(),
          organizationId: organization.id,
          code: input.agencyCode,
          name: input.agencyName,
        })
        .returning();

      const createdServices = await tx
        .insert(services)
        .values(
          template.services.map((s, i) => ({
            id: newId(),
            agencyId: agency.id,
            prefix: s.prefix,
            name: s.name,
            icon: s.icon,
            color: s.color,
            avgServiceMinutes: s.avgServiceMinutes,
            dailyQuota: s.dailyQuota ?? null,
            sortOrder: i,
          })),
        )
        .returning();

      const createdCounters = await tx
        .insert(counters)
        .values(
          Array.from({ length: input.counterCount }, (_, i) => ({
            id: newId(),
            agencyId: agency.id,
            label: `Guichet ${i + 1}`,
          })),
        )
        .returning();

      if (createdCounters.length && createdServices.length) {
        await tx
          .insert(counterServices)
          .values(
            createdCounters.flatMap((c) =>
              createdServices.map((s) => ({
                counterId: c.id,
                serviceId: s.id,
              })),
            ),
          );
      }

      const reasons = await tx
        .insert(rejectReasons)
        .values(
          DEFAULT_REJECT_REASONS.map((label) => ({
            id: newId(),
            organizationId: organization.id,
            label,
          })),
        )
        .returning();

      return {
        organization,
        agency,
        services: createdServices,
        counters: createdCounters,
        rejectReasons: reasons,
      };
    });
  }
}
