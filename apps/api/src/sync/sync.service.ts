import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Role, SectorRules } from '@qms/shared';
import { randomBytes } from 'node:crypto';
import {
  eq,
  getTableColumns,
  inArray,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import type { AuthUser } from '../auth/auth.types.js';
import { InjectDb, type Db, type DbOrTx } from '../db/db.module.js';
import {
  agencies,
  counterServices,
  counters,
  organizations,
  rejectReasons,
  services,
  syncCredentials,
  ticketEvents,
  ticketSteps,
  tickets,
  users,
} from '../db/schema.js';
import { hashToken } from '../devices/devices.service.js';
import {
  SHADOW_PASSWORD,
  shadowEmail,
  syncBatchSchema,
  type SyncBatch,
  type SyncIdentity,
} from './sync.types.js';

const CHUNK = 500;

/** `col = excluded.col` pour toutes les colonnes sauf celles indiquées (upsert complet). */
function excludedSet<T extends PgTable>(table: T, keep: string[] = ['id']) {
  const set: Record<string, SQL> = {};
  for (const [key, col] of Object.entries(getTableColumns(table))) {
    if (!keep.includes(key)) set[key] = sql.raw(`excluded."${col.name}"`);
  }
  return set;
}

async function inChunks<T>(rows: T[], fn: (chunk: T[]) => Promise<unknown>) {
  for (let i = 0; i < rows.length; i += CHUNK) await fn(rows.slice(i, i + CHUNK));
}

/**
 * Serveur central : autorise les agences et recopie leur activité. Le cloud ne crée ni ne modifie
 * aucun ticket lui-même ; il tient une copie fidèle pour les vues et rapports multi-agences.
 */
@Injectable()
export class SyncService {
  constructor(@InjectDb() private readonly db: Db) {}

  /** Délivre (ou remplace) le jeton de synchronisation d'une agence. */
  async issueCredential(
    organizationId: string,
    agencyId: string,
    token = randomBytes(32).toString('base64url'),
  ): Promise<string> {
    const tokenHash = hashToken(token);
    await this.db
      .insert(syncCredentials)
      .values({ agencyId, organizationId, tokenHash })
      .onConflictDoUpdate({
        target: syncCredentials.agencyId,
        set: { organizationId, tokenHash, createdAt: new Date() },
      });
    return token;
  }

  async authenticate(token: string | undefined): Promise<SyncIdentity> {
    if (token) {
      const [cred] = await this.db
        .select({
          organizationId: syncCredentials.organizationId,
          agencyId: syncCredentials.agencyId,
        })
        .from(syncCredentials)
        .where(eq(syncCredentials.tokenHash, hashToken(token)));
      if (cred) return cred;
    }
    throw new UnauthorizedException('Jeton de synchronisation invalide');
  }

  /** Dernier contact de l'agence (elle se présente avant chaque envoi, même sans données). */
  async touch(agencyId: string) {
    await this.db
      .update(syncCredentials)
      .set({ lastSyncAt: new Date() })
      .where(eq(syncCredentials.agencyId, agencyId));
  }

  /** Agences autorisées et date de leur dernier contact (tous les clients pour le super-administrateur). */
  async listAgencies(user: AuthUser) {
    const rows = await this.db
      .select({
        agencyId: syncCredentials.agencyId,
        organizationId: syncCredentials.organizationId,
        agencyName: agencies.name,
        lastSyncAt: syncCredentials.lastSyncAt,
      })
      .from(syncCredentials)
      .leftJoin(agencies, eq(agencies.id, syncCredentials.agencyId))
      .orderBy(syncCredentials.createdAt);
    if (user.roles.includes('SUPER_ADMIN')) return rows;
    return rows.filter(
      (r) =>
        r.organizationId === user.organizationId &&
        (!user.agencyId || r.agencyId === user.agencyId),
    );
  }

  /** Applique un lot reçu d'une agence, en une transaction. Rejouer un lot ne change rien. */
  async apply(who: SyncIdentity, body: unknown) {
    const parsed = syncBatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(
        `Lot de synchronisation invalide : ${z.prettifyError(parsed.error)}`,
      );
    }
    const b = parsed.data;
    this.check(who, b);

    await this.db.transaction(async (tx) => {
      await this.upsertReference(tx, who, b);
      await inChunks(
        b.tickets.map((t) => ({
          ...t,
          priority: t.priority as never,
          status: t.status as never,
          channel: t.channel as never,
          language: t.language as never,
          phone: null,
        })),
        (rows) =>
          tx
            .insert(tickets)
            .values(rows)
            .onConflictDoUpdate({
              target: tickets.id,
              set: excludedSet(tickets, ['id', 'phone']),
              // Un lot rejoué en retard n'écrase pas un état plus récent.
              setWhere: sql`${tickets.updatedAt} <= excluded.updated_at`,
            }),
      );
      await inChunks(b.steps, (rows) =>
        tx
          .insert(ticketSteps)
          .values(rows)
          .onConflictDoUpdate({ target: ticketSteps.id, set: excludedSet(ticketSteps) }),
      );
      await inChunks(
        b.events.map((e) => ({
          ...e,
          fromStatus: e.fromStatus as never,
          toStatus: e.toStatus as never,
        })),
        (rows) => tx.insert(ticketEvents).values(rows).onConflictDoNothing(),
      );
      await tx
        .update(syncCredentials)
        .set({ lastSyncAt: new Date() })
        .where(eq(syncCredentials.agencyId, who.agencyId));
    });
    return { tickets: b.tickets.length, events: b.events.length };
  }

  /** Tout le lot doit concerner l'agence et le client du jeton. */
  private check(who: SyncIdentity, b: SyncBatch) {
    const deny = (what: string): never => {
      throw new ForbiddenException(
        `Lot refusé : ${what} n’appartient pas à l’agence autorisée par ce jeton`,
      );
    };
    if (b.organization.id !== who.organizationId) deny('le client');
    if (b.agency.id !== who.agencyId || b.agency.organizationId !== who.organizationId)
      deny('l’agence');
    if (b.services.some((s) => s.agencyId !== who.agencyId)) deny('un service');
    if (b.counters.some((c) => c.agencyId !== who.agencyId)) deny('un guichet');
    if (b.tickets.some((t) => t.agencyId !== who.agencyId)) deny('un ticket');
    if (b.rejectReasons.some((r) => r.organizationId !== who.organizationId))
      deny('un motif de rejet');
    const serviceIds = new Set(b.services.map((s) => s.id));
    const counterIds = new Set(b.counters.map((c) => c.id));
    const ticketIds = new Set(b.tickets.map((t) => t.id));
    if (b.counterServices.some((cs) => !counterIds.has(cs.counterId) || !serviceIds.has(cs.serviceId)))
      deny('un guichet');
    if (b.tickets.some((t) => !serviceIds.has(t.serviceId))) deny('un service');
    if ([...b.steps, ...b.events].some((x) => !ticketIds.has(x.ticketId))) deny('un ticket');
  }

  private async upsertReference(tx: DbOrTx, who: SyncIdentity, b: SyncBatch) {
    await tx
      .insert(organizations)
      .values({ ...b.organization, sector: b.organization.sector as never, rules: b.organization.rules as unknown as SectorRules })
      .onConflictDoUpdate({ target: organizations.id, set: excludedSet(organizations, ['id', 'createdAt']) });
    await tx
      .insert(agencies)
      .values(b.agency)
      .onConflictDoUpdate({ target: agencies.id, set: excludedSet(agencies, ['id', 'createdAt']) });

    // Fiches d'agents : nom et rôles seulement, sans adresse e-mail ni mot de passe, inactives.
    // Un compte propre au cloud (vrai mot de passe) n'est jamais modifié par une agence.
    if (b.users.length) {
      await tx
        .insert(users)
        .values(
          b.users.map((u) => ({
            id: u.id,
            organizationId: who.organizationId,
            agencyId: u.agencyId === who.agencyId ? who.agencyId : null,
            email: shadowEmail(u.id),
            fullName: u.fullName,
            passwordHash: SHADOW_PASSWORD,
            roles: u.roles.filter((r) => r !== 'SUPER_ADMIN') as Role[],
            active: false,
          })),
        )
        .onConflictDoUpdate({
          target: users.id,
          set: {
            fullName: sql`excluded.full_name`,
            roles: sql`excluded.roles`,
            agencyId: sql`coalesce(excluded.agency_id, ${users.agencyId})`,
          },
          setWhere: sql`${users.passwordHash} = ${SHADOW_PASSWORD} and ${users.organizationId} = excluded.organization_id`,
        });
    }

    if (b.services.length) {
      await tx
        .insert(services)
        .values(b.services.map((s) => ({ ...s, name: s.name as never })))
        .onConflictDoUpdate({ target: services.id, set: excludedSet(services) });
    }
    if (b.counters.length) {
      await tx
        .insert(counters)
        .values(b.counters.map((c) => ({ ...c, status: c.status as never })))
        .onConflictDoUpdate({ target: counters.id, set: excludedSet(counters) });
      await tx.delete(counterServices).where(
        inArray(
          counterServices.counterId,
          b.counters.map((c) => c.id),
        ),
      );
      if (b.counterServices.length) await tx.insert(counterServices).values(b.counterServices);
    }
    if (b.rejectReasons.length) {
      await tx
        .insert(rejectReasons)
        .values(b.rejectReasons)
        .onConflictDoUpdate({ target: rejectReasons.id, set: excludedSet(rejectReasons) });
    }
  }
}
