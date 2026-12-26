import { Routes } from '@angular/router';
import { roleGuard } from './core/role.guard';

/**
 * Adresses de l'application :
 * - /borne/:agencyId, /ecran/:agencyId, /ecran/:agencyId/guichet/:counterId : équipements
 *   (appairés par `?jeton=…`, voir docs/api.md) ;
 * - /connexion, /agent, /supervision, /admin, /clients : personnel connecté, selon son rôle.
 */
export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'connexion' },
  { path: 'connexion', title: 'Connexion', loadComponent: () => import('./features/login/login.page').then((m) => m.LoginPage) },
  { path: 'borne/:agencyId', title: 'Borne', loadComponent: () => import('./features/kiosk/kiosk.page').then((m) => m.KioskPage) },
  { path: 'ecran/:agencyId', title: 'Écran d’appel', loadComponent: () => import('./features/display/display.page').then((m) => m.DisplayPage) },
  {
    path: 'ecran/:agencyId/guichet/:counterId',
    title: 'Écran de guichet',
    loadComponent: () => import('./features/display/counter-display.page').then((m) => m.CounterDisplayPage),
  },
  {
    path: 'agent',
    title: 'Poste agent',
    canActivate: [roleGuard('AGENT')],
    loadComponent: () => import('./features/agent/agent.page').then((m) => m.AgentPage),
  },
  {
    path: 'supervision',
    title: 'Supervision',
    canActivate: [roleGuard('SUPERVISOR', 'ADMIN', 'RECEPTION', 'AUDITOR', 'SUPER_ADMIN')],
    loadComponent: () => import('./features/supervision/supervision.page').then((m) => m.SupervisionPage),
  },
  {
    path: 'admin',
    title: 'Administration',
    canActivate: [roleGuard('ADMIN', 'SUPER_ADMIN')],
    loadComponent: () => import('./features/admin/admin.page').then((m) => m.AdminPage),
  },
  {
    path: 'clients',
    title: 'Clients',
    canActivate: [roleGuard('SUPER_ADMIN')],
    loadComponent: () => import('./features/clients/clients.page').then((m) => m.ClientsPage),
  },
  { path: '**', redirectTo: 'connexion' },
];
