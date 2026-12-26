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

  /** Vérifie le mot de passe et ouvre une session ; renvoie le secret du cookie et l'utilisateur. */
  async login(email: string, password: string, meta: { ip?: string; userAgent?: string } = {}) {
    const user = await this.users.findByEmail(email);
    const ok = user
      ? user.active && (await argon2.verify(user.passwordHash, password))
      : await argon2.verify(await getDummyHash(), password).then(() => false);
    if (!user || !ok)
      throw new UnauthorizedException('E-mail ou mot de passe incorrect');
    return {
      token: await this.sessions.create(user.id, meta),
      user: toPublicUser(user),
    };
  }
}
