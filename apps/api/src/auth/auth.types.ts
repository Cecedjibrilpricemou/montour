import type { Role } from '@qms/shared';

/** Contenu du jeton JWT, disponible dans `request.user`. */
export interface AuthUser {
  sub: string;
  roles: Role[];
  organizationId: string | null;
  agencyId: string | null;
}
