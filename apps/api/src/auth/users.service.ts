import { ConflictException, Injectable } from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import argon2 from 'argon2';
import type { Role } from '@qms/shared';
import { InjectDb, type Db, type DbOrTx } from '../db/db.module.js';
import { newId } from '../db/ids.js';
import { users } from '../db/schema.js';
import { SessionsService } from './sessions.service.js';

export interface CreateUserInput {
  email: string;
  fullName: string;
  password: string;
  roles: Role[];
  organizationId: string | null;
  agencyId: string | null;
}

export type PublicUser = Omit<typeof users.$inferSelect, 'passwordHash'>;

export function toPublicUser(u: typeof users.$inferSelect): PublicUser {
  const { passwordHash: _hash, ...rest } = u;
  return rest;
}

@Injectable()
export class UsersService {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly sessions: SessionsService,
  ) {}

  /** `tx` : pour créer le compte dans une transaction plus large (création d'un client). */
  async create(input: CreateUserInput, tx: DbOrTx = this.db): Promise<PublicUser> {
    const email = input.email.trim().toLowerCase();
    if (await this.findByEmail(email))
      throw new ConflictException('Un compte existe déjà avec cet e-mail');
    const [u] = await tx
      .insert(users)
      .values({
        id: newId(),
        email,
        fullName: input.fullName,
        passwordHash: await argon2.hash(input.password, {
          type: argon2.argon2id,
        }),
        roles: input.roles,
        organizationId: input.organizationId,
        agencyId: input.agencyId,
      })
      .returning();
    return toPublicUser(u);
  }

  async update(
    id: string,
    patch: Partial<
      Pick<
        typeof users.$inferInsert,
        'fullName' | 'roles' | 'agencyId' | 'active' | 'uiLanguage'
      >
    >,
  ) {
    const [u] = await this.db
      .update(users)
      .set(patch)
      .where(eq(users.id, id))
      .returning();
    // Compte désactivé : ses sessions (et connexions temps réel) tombent immédiatement.
    if (patch.active === false) await this.sessions.revokeUser(id);
    return toPublicUser(u);
  }

  async setPassword(id: string, password: string) {
    await this.db
      .update(users)
      .set({
        passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
      })
      .where(eq(users.id, id));
    // Mot de passe changé : les sessions ouvertes avec l'ancien sont fermées.
    await this.sessions.revokeUser(id);
  }

  /** Adresse corrigée et nouveau mot de passe ensemble ; les sessions ouvertes sont fermées. */
  async setEmailAndPassword(id: string, email: string, password: string): Promise<PublicUser> {
    const [u] = await this.db
      .update(users)
      .set({ email, passwordHash: await argon2.hash(password, { type: argon2.argon2id }) })
      .where(eq(users.id, id))
      .returning();
    await this.sessions.revokeUser(id);
    return toPublicUser(u);
  }

  async listByOrganization(organizationId: string | null) {
    const q = this.db.select().from(users);
    const rows = await (
      organizationId ? q.where(eq(users.organizationId, organizationId)) : q
    ).orderBy(asc(users.email));
    return rows.map(toPublicUser);
  }

  async findByEmail(email: string) {
    const [u] = await this.db
      .select()
      .from(users)
      .where(eq(users.email, email.trim().toLowerCase()));
    return u;
  }

  async findById(id: string) {
    const [u] = await this.db.select().from(users).where(eq(users.id, id));
    return u;
  }
}
