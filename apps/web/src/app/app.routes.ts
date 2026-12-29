import { Routes } from '@angular/router';
import { roleGuard } from './core/role.guard';

/**
 * Adresses de l'application :
 * - /borne/:agencyId, /ecran/:agencyId, /ecran/:agencyId/guichet/:counterId : équipements
 *   (appairés par `?jeton=…`, voir docs/api.md) ;
 * - /connexion ; puis, dans le cadre commun : /agent, /supervision, /visiteurs, /admin, /profil (personnel
 *   connecté, selon son rôle). Le super-administrateur (l'éditeur) a son espace : /editeur
 *   (tableau de bord), /clients (?secteur=, ?client=), /clients/nouveau, /parametres, /parametres/secteurs et /profil ;
 *   la supervision et l'administration d'une agence appartiennent au client.
 */
export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'connexion' },
  { path: 'connexion', title: 'Connexion', loadComponent: () => import('./features/login/login.page').then((m) => m.LoginPage) },
  { path: 'borne/:agencyId', title: 'Borne', loadComponent: () => import('./features/kiosk/kiosk.page').then((m) => m.KioskPage) },
  {
    path: 'visite/:token',
    title: 'Répondre à un visiteur',
    loadComponent: () => import('./features/visit-answer/visit-answer.page').then((m) => m.VisitAnswerPageComponent),
  },
  { path: 'ecran/:agencyId', title: 'Écran d’appel', loadComponent: () => import('./features/display/display.page').then((m) => m.DisplayPage) },
  {
    path: 'ecran/:agencyId/guichet/:counterId',
    title: 'Écran de guichet',
    loadComponent: () => import('./features/display/counter-display.page').then((m) => m.CounterDisplayPage),
  },
  // Postes du personnel, dans le cadre commun (menu à gauche, compte en haut).
  {
    path: '',
    loadComponent: () => import('./ui/shell').then((m) => m.Shell),
    children: [
      {
        path: 'agent',
        title: 'Poste agent',
        canActivate: [roleGuard('AGENT')],
        loadComponent: () => import('./features/agent/agent.page').then((m) => m.AgentPage),
      },
      {
        path: 'supervision',
        title: 'Supervision',
        canActivate: [roleGuard('SUPERVISOR', 'ADMIN', 'RECEPTION', 'AUDITOR')],
        loadComponent: () => import('./features/supervision/supervision.page').then((m) => m.SupervisionPage),
      },
      {
        path: 'visiteurs',
        title: 'Mes visiteurs',
        canActivate: [roleGuard('AGENT', 'SUPERVISOR', 'ADMIN', 'RECEPTION', 'MANAGER', 'CUSTOMER_EXPERIENCE', 'AUDITOR')],
        loadComponent: () => import('./features/visitors/visitors.page').then((m) => m.VisitorsPage),
      },
      {
        path: 'accueil-visiteurs',
        title: 'Accueil des visiteurs',
        canActivate: [roleGuard('RECEPTION', 'SUPERVISOR', 'ADMIN', 'MANAGER')],
        loadComponent: () => import('./features/reception-visits/reception-visits.page').then((m) => m.ReceptionVisitsPage),
      },
      {
        path: 'admin',
        title: 'Administration',
        canActivate: [roleGuard('ADMIN')],
        loadComponent: () => import('./features/admin/admin.page').then((m) => m.AdminPage),
      },
      {
        path: 'editeur',
        title: 'Tableau de bord',
        canActivate: [roleGuard('SUPER_ADMIN')],
        loadComponent: () => import('./features/editor/dashboard.page').then((m) => m.DashboardPage),
      },
      {
        path: 'clients',
        title: 'Clients',
        canActivate: [roleGuard('SUPER_ADMIN')],
        loadComponent: () => import('./features/clients/clients.page').then((m) => m.ClientsPage),
      },
      {
        path: 'clients/nouveau',
        title: 'Nouveau client',
        canActivate: [roleGuard('SUPER_ADMIN')],
        loadComponent: () => import('./features/clients/new-client.page').then((m) => m.NewClientPage),
      },
      {
        path: 'parametres',
        title: 'Paramètres',
        canActivate: [roleGuard('SUPER_ADMIN')],
        loadComponent: () => import('./features/settings/settings.page').then((m) => m.SettingsPage),
      },
      {
        path: 'parametres/secteurs',
        title: 'Secteurs d’activité',
        canActivate: [roleGuard('SUPER_ADMIN')],
        loadComponent: () => import('./features/settings/sectors.page').then((m) => m.SectorsPage),
      },
      {
        path: 'profil',
        title: 'Mon profil',
        canActivate: [roleGuard('AGENT', 'SUPERVISOR', 'ADMIN', 'RECEPTION', 'AUDITOR', 'SUPER_ADMIN')],
        loadComponent: () => import('./features/profile/profile.page').then((m) => m.ProfilePage),
      },
    ],
  },
  { path: '**', redirectTo: 'connexion' },
];
