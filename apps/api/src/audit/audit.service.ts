import { Injectable } from '@nestjs/common';
import { desc, eq } from 'drizzle-orm';
import { InjectDb, type Db, type DbOrTx } from '../db/db.module.js';
import { newId } from '../db/ids.js';
import { auditLogs } from '../db/schema.js';
import type { AuthUser } from '../auth/auth.types.js';

export interface AuditEntry {
  organizationId: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  /** Ne jamais y mettre de mot de passe ni de donnée personnelle sensible. */
  data?: Record<string, unknown>;
  ip?: string | null;
}

/** Journal d'audit des actions d'administration (slide 14). Ajout seul : rien n'est modifié ni supprimé. */
@Injectable()
export class AuditService {
  constructor(@InjectDb() private readonly db: Db) {}

  async log(
    actor: AuthUser | null,
    entry: AuditEntry,
    tx: DbOrTx = this.db,
  ): Promise<void> {
    await tx.insert(auditLogs).values({
      id: newId(),
      organizationId: entry.organizationId,
      actorUserId: actor?.sub ?? null,
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId ?? null,
      data: entry.data ?? null,
      ip: entry.ip ?? null,
    });
  }

  /** Entrées les plus récentes d'abord ; SUPER_ADMIN voit tout, les autres leur organisation. */
  list(user: AuthUser, limit = 200) {
    const q = this.db.select().from(auditLogs);
    const filtered = user.roles.includes('SUPER_ADMIN')
      ? q
      : q.where(
          eq(
            auditLogs.organizationId,
            user.organizationId ?? '00000000-0000-0000-0000-000000000000',
          ),
        );
    return filtered
      .orderBy(desc(auditLogs.id))
      .limit(Math.min(Math.max(limit, 1), 1000));
  }
}
