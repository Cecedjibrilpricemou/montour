import { ConflictException, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { UsersService } from './users.service.js';

/**
 * Premier compte d'un serveur neuf : le super-administrateur de l'éditeur, défini au déploiement
 * (SUPER_ADMIN_EMAIL, SUPER_ADMIN_NAME, SUPER_ADMIN_PASSWORD dans Dokploy).
 * Créé au démarrage s'il n'existe pas ; un compte existant n'est jamais modifié (son mot de
 * passe a pu être changé dans « Mon profil »). Le mot de passe n'est écrit nulle part.
 */
@Injectable()
export class SuperAdminBootstrap implements OnApplicationBootstrap {
  private readonly logger = new Logger('Démarrage');

  constructor(
    private readonly config: ConfigService,
    private readonly users: UsersService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const email = this.config.get<string>('SUPER_ADMIN_EMAIL');
    const password = this.config.get<string>('SUPER_ADMIN_PASSWORD');
    if (!email || !password) return;
    if (await this.users.findByEmail(email)) return;
    try {
      await this.users.create({
        email,
        fullName: this.config.get<string>('SUPER_ADMIN_NAME') ?? 'Super-administrateur',
        password,
        roles: ['SUPER_ADMIN'],
        organizationId: null,
        agencyId: null,
      });
      this.logger.log(`Super-administrateur créé : ${email}`);
    } catch (e) {
      // Deux instances qui démarrent ensemble : la seconde trouve le compte déjà créé.
      const err = e as { code?: string; cause?: { code?: string } };
      const taken = e instanceof ConflictException || err?.code === '23505' || err?.cause?.code === '23505';
      if (!taken) throw e;
    }
  }
}
