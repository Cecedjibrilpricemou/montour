import { HttpErrorResponse, type HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { AuthStore } from './auth.store';
import { DeviceStore } from './device.store';
import { Toaster } from './toast';

const isApi = (url: string) => url.startsWith('/api/');

/**
 * La session voyage dans le cookie HttpOnly (même origine) : rien à ajouter aux requêtes.
 * Une session expirée ou révoquée (401) renvoie à la page de connexion.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (!isApi(req.url)) return next(req);
  const auth = inject(AuthStore);
  const router = inject(Router);
  const toast = inject(Toaster);
  return next(req).pipe(
    catchError((e: unknown) => {
      if (e instanceof HttpErrorResponse && e.status === 401 && auth.isLoggedIn() && !req.url.endsWith('/auth/login')) {
        auth.setUser(null);
        void router.navigateByUrl('/connexion');
        toast.warning(
          'Session terminée',
          'Elle a expiré, ou a été fermée depuis un autre appareil ou par l’administrateur. Reconnectez-vous.',
        );
      }
      return throwError(() => e);
    }),
  );
};

/** Jeton d'équipement pour la borne et les écrans appairés. */
export const deviceInterceptor: HttpInterceptorFn = (req, next) => {
  const token = inject(DeviceStore).token();
  if (!token || !isApi(req.url)) return next(req);
  return next(req.clone({ setHeaders: { 'X-Device-Token': token } }));
};
