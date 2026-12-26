import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { InjectDb, type Db } from '../db/db.module.js';
import { agencies, counters, services, users } from '../db/schema.js';
import type { AuthUser } from './auth.types.js';

/** Cloisonnement : un utilisateur n'agit que dans son agence, ou dans les agences de son organisation. */
@Injectable()
export class AccessService {
  constructor(@InjectDb() private readonly db: Db) {}

  /** Contrôle l'accès à une agence et la renvoie. */
  async assertAgency(user: AuthUser, agencyId: string) {
    const [agency] = await this.db
      .select()
      .from(agencies)
      .where(eq(agencies.id, agencyId));
    if (!agency) throw new NotFoundException('Agence introuvable');
    if (user.roles.includes('SUPER_ADMIN')) return agency;
    const allowed = user.agencyId
      ? user.agencyId === agencyId
      : user.organizationId === agency.organizationId;
    if (!allowed)
      throw new ForbiddenException("Vous n'avez pas accès à cette agence");
    return agency;
  }

  /** Gestion d'une organisation : ses administrateurs (ou le super-administrateur). */
  assertOrganization(user: AuthUser, organizationId: string | null): void {
    if (user.roles.includes('SUPER_ADMIN')) return;
    if (!organizationId || user.organizationId !== organizationId) {
      throw new ForbiddenException(
        "Vous n'avez pas accès à cette organisation",
      );
    }
  }

  /** Renvoie l'agence et l'organisation d'une agence, après contrôle d'accès en gestion. */
  async manageAgency(user: AuthUser, agencyId: string) {
    const [agency] = await this.db
      .select()
      .from(agencies)
      .where(eq(agencies.id, agencyId));
    if (!agency) throw new NotFoundException('Agence introuvable');
    this.assertOrganization(user, agency.organizationId);
    return agency;
  }

  async manageService(user: AuthUser, serviceId: string) {
    const [row] = await this.db
      .select({ service: services, organizationId: agencies.organizationId })
      .from(services)
      .innerJoin(agencies, eq(agencies.id, services.agencyId))
      .where(eq(services.id, serviceId));
    if (!row) throw new NotFoundException('Service introuvable');
    this.assertOrganization(user, row.organizationId);
    return row;
  }

  async manageCounter(user: AuthUser, counterId: string) {
    const [row] = await this.db
      .select({ counter: counters, organizationId: agencies.organizationId })
      .from(counters)
      .innerJoin(agencies, eq(agencies.id, counters.agencyId))
      .where(eq(counters.id, counterId));
    if (!row) throw new NotFoundException('Guichet introuvable');
    this.assertOrganization(user, row.organizationId);
    return row;
  }

  async manageUser(user: AuthUser, userId: string) {
    const [target] = await this.db
      .select()
      .from(users)
      .where(eq(users.id, userId));
    if (!target) throw new NotFoundException('Utilisateur introuvable');
    this.assertOrganization(user, target.organizationId);
    if (
      target.roles.includes('SUPER_ADMIN') &&
      !user.roles.includes('SUPER_ADMIN')
    ) {
      throw new ForbiddenException(
        'Seul un super-administrateur peut modifier ce compte',
      );
    }
    return target;
  }
}
