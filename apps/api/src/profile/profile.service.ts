import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import argon2 from 'argon2';
import { InjectDb, type Db } from '../db/db.module.js';
import { agencies, organizations, userPhotos, users } from '../db/schema.js';
import { UsersService } from '../auth/users.service.js';
import type { UiLanguage } from '@qms/shared';
import type { ProfileDto } from './profile.dto.js';

/** Ce que chaque membre du personnel peut voir et changer de son propre compte. */
@Injectable()
export class ProfileService {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly users: UsersService,
  ) {}

  async get(userId: string): Promise<ProfileDto> {
    const [row] = await this.db
      .select({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        roles: users.roles,
        organizationId: users.organizationId,
        organizationName: organizations.name,
        brandColor: organizations.brandColor,
        accentColor: organizations.accentColor,
        agencyId: users.agencyId,
        agencyName: agencies.name,
        photoUpdatedAt: userPhotos.updatedAt,
        uiLanguage: users.uiLanguage,
        createdAt: users.createdAt,
      })
      .from(users)
      .leftJoin(organizations, eq(organizations.id, users.organizationId))
      .leftJoin(agencies, eq(agencies.id, users.agencyId))
      .leftJoin(userPhotos, eq(userPhotos.userId, users.id))
      .where(eq(users.id, userId));
    if (!row) throw new NotFoundException('Compte introuvable');
    const { brandColor, accentColor, ...rest } = row;
    return {
      ...rest,
      hasPhoto: row.photoUpdatedAt !== null,
      brand: brandColor ? { color: brandColor, accent: accentColor } : null,
    };
  }

  async rename(userId: string, fullName: string): Promise<ProfileDto> {
    await this.users.update(userId, { fullName });
    return this.get(userId);
  }

  async setLanguage(userId: string, uiLanguage: UiLanguage): Promise<ProfileDto> {
    await this.users.update(userId, { uiLanguage });
    return this.get(userId);
  }

  /** Vérifie le mot de passe actuel puis enregistre le nouveau (toutes les sessions sont fermées). */
  async changePassword(userId: string, current: string, next: string): Promise<void> {
    const user = await this.users.findById(userId);
    if (!user) throw new NotFoundException('Compte introuvable');
    // 400 et non 401 : une erreur de saisie ne doit pas déconnecter la page.
    if (!(await argon2.verify(user.passwordHash, current)))
      throw new BadRequestException('Mot de passe actuel incorrect');
    if (current === next)
      throw new BadRequestException('Choisissez un mot de passe différent de l’actuel');
    await this.users.setPassword(userId, next);
  }
}
