import {
  createParamDecorator,
  SetMetadata,
  type ExecutionContext,
} from '@nestjs/common';
import type { Role } from '@qms/shared';
import type { AuthUser } from './auth.types.js';

export const IS_PUBLIC = 'isPublic';
export const ROLES = 'roles';

/** Route accessible sans jeton (borne, affichages sur le réseau local, connexion). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Rôles autorisés. SUPER_ADMIN passe toujours. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);

/** Utilisateur connecté. */
export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthUser =>
    ctx.switchToHttp().getRequest().user,
);
