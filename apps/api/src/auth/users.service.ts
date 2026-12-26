import { ConflictException, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import argon2 from 'argon2';
import type { Role } from '@qms/shared';
import { InjectDb, type Db } from '../db/db.module.js';
import { newId } from '../db/ids.js';
import { users } from '../db/schema.js';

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
  constructor(@InjectDb() private readonly db: Db) {}

  async create(input: CreateUserInput): Promise<PublicUser> {
    const email = input.email.trim().toLowerCase();
    if (await this.findByEmail(email)) throw new ConflictException('Un compte existe déjà avec cet e-mail');
    const [u] = await this.db
      .insert(users)
      .values({
        id: newId(),
        email,
        fullName: input.fullName,
        passwordHash: await argon2.hash(input.password, { type: argon2.argon2id }),
        roles: input.roles,
        organizationId: input.organizationId,
        agencyId: input.agencyId,
      })
      .returning();
    return toPublicUser(u);
  }

  async findByEmail(email: string) {
    const [u] = await this.db.select().from(users).where(eq(users.email, email.trim().toLowerCase()));
    return u;
  }

  async findById(id: string) {
    const [u] = await this.db.select().from(users).where(eq(users.id, id));
    return u;
  }
}
