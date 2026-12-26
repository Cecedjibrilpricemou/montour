import { Injectable, UnauthorizedException } from '@nestjs/common';
import argon2 from 'argon2';
import { UsersService, toPublicUser } from './users.service.js';
import { SessionsService } from './sessions.service.js';

/** Empreinte factice : le temps de réponse est le même que le compte existe ou non. */
let dummyHash: Promise<string> | undefined;
const getDummyHash = () =>
  (dummyHash ??= argon2.hash('compte-inexistant', { type: argon2.argon2id }));

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly sessions: SessionsService,
  ) {}

  /** Vérifie e-mail et mot de passe (temps constant) ; renvoie le compte. */
  async checkPassword(email: string, password: string) {
    const user = await this.users.findByEmail(email);
    const ok = user
      ? user.active && (await argon2.verify(user.passwordHash, password))
      : await argon2.verify(await getDummyHash(), password).then(() => false);
    if (!user || !ok)
      throw new UnauthorizedException('E-mail ou mot de passe incorrect');
    return user;
  }

  /** Ouvre une session pour un compte actif ; renvoie le secret du cookie et l'utilisateur. */
  async openSession(userId: string, meta: { ip?: string; userAgent?: string } = {}) {
    const user = await this.users.findById(userId);
    if (!user?.active) throw new UnauthorizedException('Compte inactif');
    return {
      token: await this.sessions.create(user.id, meta),
      user: toPublicUser(user),
    };
  }
}
