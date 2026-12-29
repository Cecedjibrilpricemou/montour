import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import type { Role } from '@qms/shared';
import { AuthStore } from './auth.store';

/**
 * Page réservée au personnel connecté ayant l'un des rôles indiqués, nommément : le
 * super-administrateur (l'éditeur) n'entre que là où il est cité (ses clients, son profil), il ne
 * voit pas les écrans de gestion d'une agence.
 */
export const roleGuard =
  (...roles: Role[]): CanActivateFn =>
  () => {
    const auth = inject(AuthStore);
    const router = inject(Router);
    if (!auth.isLoggedIn()) return router.parseUrl('/connexion');
    const mine = auth.user()?.roles ?? [];
    if (roles.length && !roles.some((r) => mine.includes(r))) return router.parseUrl(auth.homePath());
    return true;
  };
