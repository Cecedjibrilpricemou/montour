import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Role } from '@qms/shared';
import { IS_PUBLIC, ROLES } from './decorators.js';
import type { AuthUser } from './auth.types.js';

/**
 * Garde globale : toute route exige un jeton valide, sauf celles marquées `@Public()`.
 * Puis vérifie les rôles déclarés par `@Roles(...)`.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    // Socket.IO : la connexion est authentifiée une fois pour toutes par la passerelle
    // (RealtimeGateway.authenticate) ; chaque message vérifie ensuite ses propres droits.
    if (ctx.getType() !== 'http') return true;
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets))
      return true;

    const req = ctx.switchToHttp().getRequest();
    const [scheme, token] = String(req.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token)
      throw new UnauthorizedException('Connexion requise');

    let user: AuthUser;
    try {
      user = await this.jwt.verifyAsync<AuthUser>(token);
    } catch {
      throw new UnauthorizedException('Session expirée ou invalide');
    }
    req.user = user;

    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(
      ROLES,
      targets,
    );
    if (
      roles?.length &&
      !user.roles.includes('SUPER_ADMIN') &&
      !roles.some((r) => user.roles.includes(r))
    ) {
      throw new ForbiddenException(
        "Vous n'avez pas les droits pour cette action",
      );
    }
    return true;
  }
}
