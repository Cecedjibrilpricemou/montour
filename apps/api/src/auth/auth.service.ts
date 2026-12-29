import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import argon2 from 'argon2';
import { UsersService, toPublicUser } from './users.service.js';
import type { AuthUser } from './auth.types.js';

/** Empreinte factice : le temps de réponse est le même que le compte existe ou non. */
let dummyHash: Promise<string> | undefined;
const getDummyHash = () =>
  (dummyHash ??= argon2.hash('compte-inexistant', { type: argon2.argon2id }));

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly jwt: JwtService,
  ) {}

  async login(email: string, password: string) {
    const user = await this.users.findByEmail(email);
    const ok = user
      ? user.active && (await argon2.verify(user.passwordHash, password))
      : await argon2.verify(await getDummyHash(), password).then(() => false);
    if (!user || !ok)
      throw new UnauthorizedException('E-mail ou mot de passe incorrect');

    const payload: AuthUser = {
      sub: user.id,
      roles: user.roles,
      organizationId: user.organizationId,
      agencyId: user.agencyId,
    };
    return {
      accessToken: await this.jwt.signAsync(payload),
      user: toPublicUser(user),
    };
  }
}
