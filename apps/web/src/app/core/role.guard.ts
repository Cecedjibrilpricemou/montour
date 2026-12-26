import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import type { Role } from '@qms/shared';
import { AuthStore } from './auth.store';

/** Page réservée au personnel connecté ayant l'un des rôles indiqués. */
export const roleGuard =
  (...roles: Role[]): CanActivateFn =>
  () => {
    const auth = inject(AuthStore);
    const router = inject(Router);
    if (!auth.isLoggedIn()) return router.parseUrl('/connexion');
    if (roles.length && !auth.hasRole(...roles)) return router.parseUrl(auth.homePath());
    return true;
  };
