import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { InjectDb, type Db } from '../db/db.module.js';
import { agencies } from '../db/schema.js';
import type { AuthUser } from './auth.types.js';

/** Cloisonnement : un utilisateur n'agit que dans son agence, ou dans les agences de son organisation. */
@Injectable()
export class AccessService {
  constructor(@InjectDb() private readonly db: Db) {}

  async assertAgency(user: AuthUser, agencyId: string): Promise<void> {
    if (user.roles.includes('SUPER_ADMIN')) return;
    const [agency] = await this.db.select().from(agencies).where(eq(agencies.id, agencyId));
    if (!agency) throw new NotFoundException('Agence introuvable');
    const allowed = user.agencyId ? user.agencyId === agencyId : user.organizationId === agency.organizationId;
    if (!allowed) throw new ForbiddenException("Vous n'avez pas accès à cette agence");
  }
}
