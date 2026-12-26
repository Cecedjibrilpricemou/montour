import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role } from '@qms/shared';
import { IS_PUBLIC, ROLES } from './decorators.js';
import { SESSION_COOKIE, readCookie, sameOrigin } from './cookies.js';
import { SessionsService } from './sessions.service.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Garde globale :
 * 1. toute requête qui modifie quelque chose doit venir de la même origine (anti-CSRF) ;
 * 2. toute route exige une session valide (cookie `qms_session`), sauf celles marquées `@Public()` ;
 * 3. les rôles déclarés par `@Roles(...)` sont vérifiés (SUPER_ADMIN passe toujours).
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly sessions: SessionsService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    // Socket.IO : la connexion est authentifiée une fois pour toutes par la passerelle
    // (RealtimeGateway.authenticate) ; chaque message vérifie ensuite ses propres droits.
    if (ctx.getType() !== 'http') return true;
    const req = ctx.switchToHttp().getRequest();

    if (!SAFE_METHODS.has(req.method) && !sameOrigin(req.headers.origin, req.headers.host)) {
      throw new ForbiddenException("Requête refusée : origine différente de celle du serveur");
    }

    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const token = readCookie(req.headers.cookie, SESSION_COOKIE);
    if (!token) throw new UnauthorizedException('Connexion requise');
    const user = await this.sessions.resolve(token);
    if (!user) throw new UnauthorizedException('Session expirée ou invalide');
    req.user = user;

    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES, targets);
    if (
      roles?.length &&
      !user.roles.includes('SUPER_ADMIN') &&
      !roles.some((r) => user.roles.includes(r))
    ) {
      throw new ForbiddenException("Vous n'avez pas les droits pour cette action");
    }
    return true;
  }
}
