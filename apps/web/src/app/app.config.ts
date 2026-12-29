import { ApplicationConfig, inject, LOCALE_ID, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { registerLocaleData } from '@angular/common';
import localeFr from '@angular/common/locales/fr';
import { routes } from './app.routes';
import { authInterceptor, deviceInterceptor } from './core/http-interceptors';
import { AuthStore } from './core/auth.store';

registerLocaleData(localeFr);

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding()),
    provideHttpClient(withFetch(), withInterceptors([authInterceptor, deviceInterceptor])),
    { provide: LOCALE_ID, useValue: 'fr' },
    // Session du personnel : retrouvée auprès du serveur (cookie) avant la première navigation.
    provideAppInitializer(() => inject(AuthStore).restore()),
  ],
};
