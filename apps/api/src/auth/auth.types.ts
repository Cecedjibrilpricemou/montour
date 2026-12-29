import type { Role } from '@qms/shared';

/** Utilisateur de la session, relu en base à chaque requête, disponible dans `request.user`. */
export interface AuthUser {
  sub: string;
  roles: Role[];
  organizationId: string | null;
  agencyId: string | null;
}
