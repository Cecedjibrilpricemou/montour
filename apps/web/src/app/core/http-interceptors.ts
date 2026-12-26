import { HttpErrorResponse, type HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { AuthStore } from './auth.store';
import { DeviceStore } from './device.store';

const isApi = (url: string) => url.startsWith('/api/');

/** Jeton de session ; une session expirée renvoie à la page de connexion. */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (!isApi(req.url)) return next(req);
  const auth = inject(AuthStore);
  const router = inject(Router);
  const token = auth.token();
  const withAuth = token && !req.url.endsWith('/auth/login') ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;
  return next(withAuth).pipe(
    catchError((e: unknown) => {
      if (e instanceof HttpErrorResponse && e.status === 401 && token) {
        auth.logout();
        void router.navigateByUrl('/connexion');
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
