import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, ElementRef, inject, signal, untracked, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import type { Role, UiLanguage } from '@qms/shared';
import { AuthStore } from '../core/auth.store';
import { ProfileStore } from '../core/profile.store';
import { Toaster } from '../core/toast';
import { ShellState } from '../core/shell-state';
import { ClientsStore } from '../core/clients.store';
import { SectorsStore } from '../core/sectors.store';
import { BrandTheme } from '../core/brand-theme';
import { VisitAlerts } from '../core/visit-alerts';
import { I18n, type I18nKey } from '../core/i18n';
import { Icon } from './icon';
import { LanguageSwitch } from './language-switch';

interface NavItem {
  path: string;
  label: I18nKey;
  icon: string;
  roles: Role[];
  /** Sous-rubriques (paramètre `section` de l'adresse) ; `clientOnly` : administrateur du client seulement. */
  sections?: { id: string; label: I18nKey; icon: string; clientOnly?: boolean }[];
  /** Menu dépliant des clients de l'éditeur, par secteur. */
  clientsMenu?: true;
  /** Pastille du nombre de messages de visite non lus. */
  visitsBadge?: true;
}

/** Tout le personnel d'un client peut recevoir des visiteurs (slides 7 et 8). */
export const STAFF_ROLES: Role[] = ['AGENT', 'SUPERVISOR', 'ADMIN', 'RECEPTION', 'MANAGER', 'CUSTOMER_EXPERIENCE', 'AUDITOR'];

/** Les espaces du personnel, dans l'ordre du travail : servir, piloter, paramétrer, déployer. */
export const NAV: NavItem[] = [
  { path: '/agent', label: 'nav.agent', icon: 'ticket', roles: ['AGENT'] },
  { path: '/supervision', label: 'nav.supervision', icon: 'chart', roles: ['SUPERVISOR', 'ADMIN', 'RECEPTION', 'AUDITOR'] },
  { path: '/visiteurs', label: 'nav.visitors', icon: 'clock', roles: STAFF_ROLES, visitsBadge: true },
  { path: '/accueil-visiteurs', label: 'nav.reception', icon: 'reception', roles: ['RECEPTION', 'SUPERVISOR', 'ADMIN', 'MANAGER'] },
  {
    path: '/admin',
    label: 'nav.admin',
    icon: 'settings',
    roles: ['ADMIN'],
    sections: [
      { id: 'agencies', label: 'nav.admin.agencies', icon: 'building', clientOnly: true },
      { id: 'users', label: 'nav.admin.users', icon: 'users' },
      { id: 'services', label: 'nav.admin.services', icon: 'list' },
      { id: 'counters', label: 'nav.admin.counters', icon: 'door' },
      { id: 'reasons', label: 'nav.admin.reasons', icon: 'complaint' },
      { id: 'devices', label: 'nav.admin.devices', icon: 'monitor' },
    ],
  },
  // L'éditeur : son tableau de bord, ses clients (menu dépliant par secteur), les paramètres.
  { path: '/editeur', label: 'nav.editor', icon: 'dashboard', roles: ['SUPER_ADMIN'] },
  { path: '/clients', label: 'nav.clients', icon: 'building', roles: ['SUPER_ADMIN'], clientsMenu: true },
  { path: '/parametres', label: 'nav.settings', icon: 'settings', roles: ['SUPER_ADMIN'] },
];

/** Menu réduit à ses icônes, retenu sur ce poste. */
const RAIL_KEY = 'qms.menu.reduit';

/**
 * Cadre des postes du personnel : menu à gauche (espaces permis par le rôle, profil,
 * déconnexion), en-tête avec l'agence et le menu du compte, contenu de la page au centre.
 * Sur petit écran, le menu devient un tiroir ouvert par le bouton « Menu ».
 */
@Component({
  selector: 'app-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, Icon, LanguageSwitch],
  host: { '(document:keydown.escape)': 'closeAll()', '[class.rail]': 'rail()' },
  template: `
    <a class="skip" href="#contenu">{{ t('shell.skip') }}</a>

    <aside class="side" [class.open]="drawer()" [attr.aria-label]="t('shell.mainMenu')">
      <div class="brand">
        <span class="mark" aria-hidden="true">M</span>
        <span class="brand-text">
          <strong>MonTour</strong>
          <small>{{ t('shell.tagline') }}</small>
        </span>
      </div>

      <nav class="nav" [attr.aria-label]="t('shell.spaces')">
        @for (item of links(); track item.path) {
          @if (item.clientsMenu) {
            <div class="group">
              <a class="item" [routerLink]="item.path" [class.active]="isActive(item.path)" [attr.title]="rail() ? t(item.label) : null" (click)="drawer.set(false)">
                <app-icon [name]="item.icon" [size]="20" />
                <span class="label">{{ t(item.label) }}</span>
              </a>
              <button class="toggle" type="button" aria-controls="menu-clients" [attr.aria-expanded]="clientsOpen()"
                [attr.aria-label]="clientsOpen() ? t('shell.clients.collapse') : t('shell.clients.expand')" (click)="clientsOpen.set(!clientsOpen())">
                <app-icon name="chevron-down" [size]="18" />
              </button>
            </div>
            @if (clientsOpen()) {
              <div class="sub" id="menu-clients">
                <a class="sub-item" routerLink="/clients" [class.active]="path() === '/clients' && !secteur()" [attr.aria-current]="path() === '/clients' && !secteur() ? 'page' : null" (click)="drawer.set(false)">
                  <app-icon name="list" [size]="16" /><span>{{ t('shell.clients.all') }}</span>&ngsp;<span class="n">{{ counts().all }}</span>
                </a>
                @for (s of sectorList(); track s.code) {
                  <a class="sub-item" routerLink="/clients" [queryParams]="{ secteur: s.code }" [class.active]="path() === '/clients' && secteur() === s.code" [attr.aria-current]="path() === '/clients' && secteur() === s.code ? 'page' : null" (click)="drawer.set(false)">
                    <app-icon [name]="s.icon" [size]="16" /><span>{{ sectors.pluralOf(s) }}</span>&ngsp;<span class="n">{{ counts()[s.code] ?? 0 }}</span>
                  </a>
                }
                <a class="sub-item add" routerLink="/clients/nouveau" [class.active]="path() === '/clients/nouveau'" [attr.aria-current]="path() === '/clients/nouveau' ? 'page' : null" (click)="drawer.set(false)">
                  <app-icon name="plus" [size]="16" /><span>{{ t('shell.clients.new') }}</span>
                </a>
              </div>
            }
          } @else {
            <a class="item" [routerLink]="item.path" [class.active]="isActive(item.path)" [attr.aria-current]="isActive(item.path) && !item.sections ? 'page' : null" [attr.title]="rail() ? t(item.label) : null" (click)="drawer.set(false)">
              <app-icon [name]="item.icon" [size]="20" />
              <span class="label">{{ t(item.label) }}</span>
              @if (item.visitsBadge && alerts.unread()) {
                <span class="count" [attr.aria-label]="tn('shell.unread', alerts.unread())">{{ alerts.unread() }}</span>
              }
            </a>
          }
          @if (item.sections && isActive(item.path)) {
            <div class="sub">
              @for (s of sectionsOf(item); track s.id) {
                <a class="sub-item" [routerLink]="item.path" [queryParams]="{ section: s.id }" [class.active]="section() === s.id" [attr.aria-current]="section() === s.id ? 'page' : null" [attr.title]="rail() ? t(s.label) : null" (click)="drawer.set(false)">
                  <app-icon [name]="s.icon" [size]="16" />
                  <span>{{ t(s.label) }}</span>
                </a>
              }
            </div>
          }
        }
      </nav>

      <div class="side-foot">
        <a class="item" routerLink="/profil" [class.active]="isActive('/profil')" [attr.aria-current]="isActive('/profil') ? 'page' : null" [attr.title]="rail() ? t('shell.profile') : null" (click)="drawer.set(false)">
          <app-icon name="user" [size]="20" />
          <span class="label">{{ t('shell.profile') }}</span>
        </a>
        <button class="item" type="button" [attr.title]="rail() ? t('shell.logout') : null" (click)="askLogout()">
          <app-icon name="logout" [size]="20" />
          <span class="label">{{ t('shell.logout') }}</span>
        </button>
        <button class="item collapse" type="button" [attr.title]="rail() ? t('shell.rail.expand') : null" (click)="toggleRail()">
          <app-icon [name]="rail() ? 'panel-right' : 'panel-left'" [size]="20" />
          <span class="label">{{ rail() ? t('shell.rail.expand') : t('shell.rail.collapse') }}</span>
        </button>
      </div>
    </aside>
    @if (drawer()) {
      <div class="scrim" (click)="drawer.set(false)" aria-hidden="true"></div>
    }

    <div class="main">
      <header class="head">
        <button class="menu-btn" type="button" (click)="drawer.set(true)" [attr.aria-label]="t('shell.openMenu')">
          <app-icon name="menu" [size]="22" />
        </button>
        <div class="where">
          @if (profile.profile(); as p) {
            @if (p.agencyName) {
              <strong>{{ p.agencyName }}</strong>
              <small>{{ p.organizationName }}</small>
            } @else if (p.organizationName) {
              <strong>{{ p.organizationName }}</strong>
              <small>{{ t('shell.allAgencies') }}</small>
            } @else {
              <strong>{{ t('shell.editor') }}</strong>
              <small>{{ t('shell.allClients') }}</small>
            }
          }
        </div>

        <app-language-switch [compact]="true" (choose)="chooseLanguage($event)" />
        <div class="account">
          <button #accountBtn class="account-btn" type="button" (click)="menu.set(!menu())" [attr.aria-expanded]="menu()" aria-haspopup="menu" aria-controls="menu-compte">
            <span class="avatar" aria-hidden="true">
              @if (profile.photoUrl(); as url) { <img [src]="url" alt="" /> } @else { {{ profile.initials() }} }
            </span>
            <span class="who">
              <span class="name">{{ profile.name() }}</span>
              <span class="role">{{ profile.role() }}</span>
            </span>
            <app-icon name="chevron-down" [size]="18" />
          </button>
          @if (menu()) {
            <div class="menu" id="menu-compte" role="menu" [attr.aria-label]="t('shell.account')">
              <div class="menu-head">
                <strong>{{ profile.name() }}</strong>
                <span>{{ profile.profile()?.email ?? auth.user()?.email }}</span>
              </div>
              <a role="menuitem" routerLink="/profil" (click)="menu.set(false)"><app-icon name="user" [size]="18" /> {{ t('shell.profile') }}</a>
              <a role="menuitem" routerLink="/profil" fragment="securite" (click)="menu.set(false)"><app-icon name="shield" [size]="18" /> {{ t('shell.security') }}</a>
              <hr />
              <button role="menuitem" type="button" class="danger" (click)="askLogout()"><app-icon name="logout" [size]="18" /> {{ t('shell.logout') }}</button>
            </div>
            <div class="menu-scrim" (click)="menu.set(false)" aria-hidden="true"></div>
          }
        </div>
      </header>

      <main id="contenu" class="content" tabindex="-1">
        <router-outlet />
      </main>
    </div>

    @if (confirming()) {
      <div class="modal-scrim" aria-hidden="true" (click)="confirming.set(false)"></div>
      <div class="modal" role="alertdialog" aria-modal="true" aria-labelledby="logout-title" aria-describedby="logout-text">
        @if (shell.logout().blocked; as reason) {
          <span class="modal-icon warn" aria-hidden="true"><app-icon name="alert" [size]="26" /></span>
          <h2 id="logout-title">{{ t('shell.logout.blockedTitle') }}</h2>
          <p id="logout-text">{{ reason }}</p>
          <div class="modal-actions">
            <button #confirmFirst class="btn btn-primary" type="button" (click)="confirming.set(false)">{{ t('common.back') }}</button>
          </div>
        } @else {
          <span class="modal-icon" aria-hidden="true"><app-icon name="logout" [size]="26" /></span>
          <h2 id="logout-title">{{ t('shell.logout.title') }}</h2>
          <p id="logout-text">
            {{ t('shell.logout.text') }}
            @if (shell.logout().note; as note) { <strong>{{ note }}</strong> }
          </p>
          <div class="modal-actions">
            <button #confirmFirst class="btn" type="button" (click)="confirming.set(false)">{{ t('common.cancel') }}</button>
            <button class="btn btn-danger-solid" type="button" (click)="logout()" [disabled]="leaving()">
              {{ leaving() ? t('shell.logout.leaving') : t('shell.logout.confirm') }}
            </button>
          </div>
        }
      </div>
    }
  `,
  styles: `
    :host { display: grid; grid-template-columns: 264px minmax(0, 1fr); min-height: 100dvh; }

    .skip { position: absolute; left: -999px; top: 0.5rem; z-index: 50; padding: 0.5rem 0.9rem; background: var(--signal); color: var(--signal-ink); border-radius: var(--r-s); font-weight: 700; }
    .skip:focus { left: 0.5rem; }

    /* Menu : bleu nuit, comme les panneaux d'appel ; l'espace courant porte le signal jaune. */
    .side {
      position: sticky; top: 0; height: 100dvh; display: flex; flex-direction: column; gap: 1rem;
      padding: 1rem 0.75rem; background: var(--brand); color: var(--brand-ink); overflow-y: auto;
    }
    .brand { display: flex; align-items: center; gap: 0.7rem; padding: 0.35rem 0.6rem 0.9rem; border-bottom: 1px solid color-mix(in srgb, var(--brand-ink) 10%, transparent); }
    .mark { position: relative; display: grid; place-items: center; width: 2.25rem; height: 2.25rem; border-radius: 8px; background: var(--signal); color: var(--signal-ink); font-weight: 900; font-size: 1.1rem; line-height: 1; }
    /* Coupée en deux, comme un volet du tableau des départs */
    .mark::after { content: ''; position: absolute; left: 0; right: 0; top: 50%; height: 2px; background: rgba(19, 35, 63, 0.35); }
    .brand-text { display: grid; line-height: 1.15; }
    .brand-text strong { letter-spacing: 0.04em; }
    .brand-text small { color: color-mix(in srgb, var(--brand-ink) 60%, transparent); font-size: var(--t-2); }

    .nav { display: grid; gap: 0.15rem; align-content: start; flex: 1; }
    .item {
      position: relative; display: flex; align-items: center; gap: 0.75rem; width: 100%;
      min-height: 44px; padding: 0 0.75rem; border: 0; border-radius: var(--r-s);
      background: transparent; color: color-mix(in srgb, var(--brand-ink) 74%, transparent); font-weight: 600; text-align: left; text-decoration: none;
      transition: background-color 0.15s var(--ease), color 0.15s var(--ease);
    }
    .item:hover { background: color-mix(in srgb, var(--brand-ink) 7%, transparent); color: var(--brand-ink); }
    .item.active { background: color-mix(in srgb, var(--brand-ink) 10%, transparent); color: var(--brand-ink); }
    .item.active::before { content: ''; position: absolute; left: -0.75rem; top: 8px; bottom: 8px; width: 4px; border-radius: 0 3px 3px 0; background: var(--signal); }
    .sub { display: grid; gap: 0.1rem; margin: 0.15rem 0 0.4rem 1.35rem; padding-left: 0.75rem; border-left: 1px solid color-mix(in srgb, var(--brand-ink) 14%, transparent); }
    .sub-item {
      display: flex; align-items: center; gap: 0.6rem; min-height: 38px; padding: 0 0.6rem; border-radius: var(--r-s);
      color: color-mix(in srgb, var(--brand-ink) 66%, transparent); font-size: var(--t-1); font-weight: 600; text-decoration: none;
    }
    .sub-item:hover { color: var(--brand-ink); background: color-mix(in srgb, var(--brand-ink) 6%, transparent); }
    .sub-item.active { color: var(--signal); }
    .side-foot { display: grid; gap: 0.15rem; padding-top: 0.75rem; border-top: 1px solid color-mix(in srgb, var(--brand-ink) 10%, transparent); }
    .group { position: relative; }
    .group .item { padding-right: 2.75rem; }
    .count {
      margin-left: auto; min-width: 1.4rem; height: 1.4rem; padding: 0 0.4rem; display: inline-grid; place-items: center;
      border-radius: 999px; background: var(--signal); color: var(--signal-ink); font-size: var(--t-2); font-weight: 800;
    }
    :host(.rail) .count { position: absolute; top: 4px; right: 4px; margin: 0; }
    .toggle {
      position: absolute; right: 0.3rem; top: 50%; transform: translateY(-50%); display: grid; place-items: center;
      width: 36px; height: 36px; border: 0; border-radius: var(--r-s); background: transparent; color: color-mix(in srgb, var(--brand-ink) 70%, transparent);
    }
    .toggle:hover { background: color-mix(in srgb, var(--brand-ink) 10%, transparent); color: var(--brand-ink); }
    .toggle app-icon { transition: transform 0.18s var(--ease); }
    .toggle[aria-expanded='false'] app-icon { transform: rotate(-90deg); }
    .sub-item .n {
      margin-left: auto; min-width: 1.6rem; padding: 0 0.4rem; border-radius: 999px; text-align: center;
      background: color-mix(in srgb, var(--brand-ink) 10%, transparent); color: color-mix(in srgb, var(--brand-ink) 85%, transparent); font-size: var(--t-2); font-variant-numeric: tabular-nums;
    }
    .sub-item.active .n { background: var(--signal); color: var(--signal-ink); }
    .sub-item.add { color: var(--signal); }
    .collapse { color: color-mix(in srgb, var(--brand-ink) 55%, transparent); }

    /* Menu réduit : icônes seules, nom en infobulle. */
    :host(.rail) { grid-template-columns: 76px minmax(0, 1fr); }
    :host(.rail) .side { padding-inline: 0.6rem; }
    :host(.rail) .brand { justify-content: center; padding-inline: 0; }
    :host(.rail) .brand-text, :host(.rail) .toggle, :host(.rail) .sub { display: none; }
    :host(.rail) .item { justify-content: center; padding: 0; }
    :host(.rail) .group .item { padding-right: 0; }
    :host(.rail) .item .label { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    :host(.rail) .item.active::before { left: -0.6rem; }
    .side :focus-visible { outline-color: var(--signal); }

    .main { display: flex; flex-direction: column; min-width: 0; }
    .head {
      position: sticky; top: 0; z-index: 10; display: flex; align-items: center; gap: 0.75rem;
      min-height: 60px; padding: 0.4rem clamp(1rem, 2.5vw, 1.75rem);
      background: color-mix(in srgb, var(--surface) 92%, transparent); backdrop-filter: blur(8px);
      border-bottom: 1px solid var(--line);
    }
    .menu-btn { display: none; place-items: center; width: 44px; height: 44px; border: 1px solid var(--line); border-radius: var(--r-s); background: var(--surface); }
    .where { display: grid; line-height: 1.2; min-width: 0; }
    .where strong { font-size: var(--t0); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .where small { color: var(--ink-3); font-size: var(--t-2); }

    .head app-language-switch { margin-left: auto; }
    .account { position: relative; }
    .account-btn {
      display: flex; align-items: center; gap: 0.6rem; min-height: 44px; padding: 0.2rem 0.5rem 0.2rem 0.25rem;
      border: 1px solid transparent; border-radius: 999px; background: transparent; color: var(--ink);
    }
    .account-btn:hover, .account-btn[aria-expanded='true'] { background: var(--surface-2); border-color: var(--line); }
    .avatar {
      display: grid; place-items: center; width: 2.25rem; height: 2.25rem; border-radius: 50%; overflow: hidden; flex: none;
      background: var(--ink); color: #fff; font-weight: 750; font-size: var(--t-1);
    }
    .avatar img { width: 100%; height: 100%; object-fit: cover; }
    .who { display: grid; line-height: 1.2; text-align: left; }
    .name { font-weight: 650; font-size: var(--t-1); }
    .role { font-size: var(--t-2); color: var(--ink-3); }
    .menu {
      position: absolute; right: 0; top: calc(100% + 6px); z-index: 30; width: 260px; padding: 0.4rem;
      background: var(--surface); border: 1px solid var(--line); border-radius: var(--r-m); box-shadow: var(--shadow-float);
      display: grid;
    }
    .menu-scrim { position: fixed; inset: 0; z-index: 20; }
    .menu-head { display: grid; padding: 0.6rem 0.7rem 0.7rem; border-bottom: 1px solid var(--line); margin-bottom: 0.3rem; }
    .menu-head span { color: var(--ink-3); font-size: var(--t-1); overflow-wrap: anywhere; }
    .menu a, .menu button {
      display: flex; align-items: center; gap: 0.6rem; min-height: 40px; padding: 0 0.7rem; border: 0; border-radius: var(--r-s);
      background: none; color: var(--ink); font-weight: 600; font-size: var(--t-1); text-decoration: none; text-align: left;
    }
    .menu a:hover, .menu button:hover { background: var(--surface-2); }
    .menu .danger { color: var(--alert); }
    .menu hr { border: 0; border-top: 1px solid var(--line); margin: 0.3rem 0; width: 100%; }

    .content { flex: 1; min-width: 0; outline: none; display: flex; flex-direction: column; }

    .modal-scrim { position: fixed; inset: 0; z-index: 60; background: rgba(19, 35, 63, 0.45); animation: fade 0.15s var(--ease); }
    .modal {
      position: fixed; z-index: 61; left: 50%; top: 50%; transform: translate(-50%, -50%);
      width: min(420px, calc(100vw - 2rem)); padding: 1.5rem; display: grid; gap: 0.75rem; justify-items: start;
      background: var(--surface); border-radius: var(--r-l); box-shadow: var(--shadow-float); animation: pop 0.18s var(--ease);
    }
    .modal h2 { font-size: var(--t1); font-weight: 750; }
    .modal p { color: var(--ink-2); }
    .modal p strong { display: block; margin-top: 0.5rem; color: var(--ink); }
    .modal-icon { display: grid; place-items: center; width: 3rem; height: 3rem; border-radius: 50%; background: var(--alert-soft); color: var(--alert); }
    .modal-icon.warn { background: var(--warn-soft); color: var(--warn); }
    .modal-actions { display: flex; gap: 0.6rem; justify-content: flex-end; width: 100%; margin-top: 0.5rem; flex-wrap: wrap; }
    .btn-danger-solid { background: var(--alert); border-color: var(--alert); color: #fff; }
    .btn-danger-solid:hover:not(:disabled) { background: #a20f25; border-color: #a20f25; }
    @keyframes fade { from { opacity: 0; } }
    @keyframes pop { from { opacity: 0; transform: translate(-50%, -48%) scale(0.98); } }

    .scrim { display: none; }
    @media (max-width: 960px) {
      :host { grid-template-columns: minmax(0, 1fr); }
      .side { position: fixed; z-index: 40; left: 0; top: 0; width: 280px; transform: translateX(-100%); transition: transform 0.2s var(--ease); box-shadow: var(--shadow-float); }
      .side.open { transform: none; }
      .scrim { display: block; position: fixed; inset: 0; z-index: 39; background: rgba(19, 35, 63, 0.4); }
      .menu-btn { display: grid; }
      :host(.rail) { grid-template-columns: minmax(0, 1fr); }
      :host(.rail) .brand-text, :host(.rail) .sub, :host(.rail) .toggle { display: revert; }
      :host(.rail) .item { justify-content: flex-start; padding: 0 0.75rem; }
      :host(.rail) .item .label { position: static; width: auto; height: auto; clip: auto; }
      .collapse { display: none; }
    }
    @media (max-width: 560px) { .who { display: none; } }
  `,
})
export class Shell {
  protected readonly auth = inject(AuthStore);
  protected readonly profile = inject(ProfileStore);
  protected readonly shell = inject(ShellState);
  private readonly router = inject(Router);
  private readonly toast = inject(Toaster);
  private readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;
  protected readonly tn = this.i18n.tn;

  private readonly clients = inject(ClientsStore);
  protected readonly sectors = inject(SectorsStore);
  private readonly theme = inject(BrandTheme);
  protected readonly alerts = inject(VisitAlerts);
  protected readonly counts = this.clients.counts;
  protected readonly sectorList = this.sectors.shown;
  /** Menu des clients déplié. */
  protected readonly clientsOpen = signal(true);
  /** Menu réduit à ses icônes (grand écran), retenu sur ce poste. */
  protected readonly rail = signal(localStorage.getItem(RAIL_KEY) === '1');

  protected readonly drawer = signal(false);
  protected readonly menu = signal(false);
  protected readonly confirming = signal(false);
  protected readonly leaving = signal(false);
  private readonly accountBtn = viewChild<ElementRef<HTMLButtonElement>>('accountBtn');
  private readonly confirmFirst = viewChild<ElementRef<HTMLButtonElement>>('confirmFirst');

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map(() => this.router.url),
    ),
    { initialValue: this.router.url },
  );
  protected readonly path = computed(() => this.url().split(/[?#]/)[0]);
  /** Secteur filtré dans la liste des clients (`?secteur=`). */
  protected readonly secteur = computed(() => new URLSearchParams(this.url().split('?')[1]?.split('#')[0] ?? '').get('secteur'));

  constructor() {
    // L'éditeur : le menu compte ses clients par secteur (liste partagée avec ses pages).
    effect(() => {
      if (this.auth.user()?.roles.includes('SUPER_ADMIN'))
        untracked(() => {
          void this.sectors.load().catch(() => undefined);
          void this.clients.load().catch(() => undefined);
        });
    });
    // Le personnel d'un client est prévenu de l'arrivée de ses visiteurs, sur toutes ses pages.
    effect(() => {
      const roles = this.auth.user()?.roles ?? [];
      if (roles.some((r) => STAFF_ROLES.includes(r)))
        untracked(() => {
          this.alerts.start();
          void this.alerts.refresh();
        });
    });
    // Le personnel d'un client travaille aux couleurs de son client ; l'éditeur, à celles de la plateforme.
    effect(() => {
      const brand = this.profile.profile()?.brand;
      untracked(() => this.theme.apply(brand?.color, brand?.accent));
    });
    inject(DestroyRef).onDestroy(() => this.theme.reset());
  }

  protected toggleRail(): void {
    this.rail.set(!this.rail());
    localStorage.setItem(RAIL_KEY, this.rail() ? '1' : '0');
  }
  protected readonly section = computed(() => {
    const q = this.url().split('?')[1]?.split('#')[0] ?? '';
    return new URLSearchParams(q).get('section') ?? 'users';
  });

  protected readonly links = computed(() => {
    const roles = this.auth.user()?.roles ?? [];
    return NAV.filter((n) => n.roles.some((r) => roles.includes(r)));
  });

  /** Administrateur du client (rattaché à aucune agence) : il crée ses agences. */
  private readonly clientLevel = computed(() => {
    const u = this.auth.user();
    return !!u?.organizationId && !u.agencyId;
  });

  protected sectionsOf(item: NavItem) {
    return (item.sections ?? []).filter((s) => !s.clientOnly || this.clientLevel());
  }

  protected isActive(path: string): boolean {
    return this.path() === path || this.path().startsWith(path + '/');
  }

  protected askLogout(): void {
    this.menu.set(false);
    this.drawer.set(false);
    this.confirming.set(true);
    queueMicrotask(() => this.confirmFirst()?.nativeElement.focus());
  }

  protected closeAll(): void {
    if (this.confirming() && !this.leaving()) this.confirming.set(false);
    if (this.menu()) {
      this.menu.set(false);
      this.accountBtn()?.nativeElement.focus();
    }
    this.drawer.set(false);
  }

  protected async logout(): Promise<void> {
    const policy = this.shell.logout();
    if (policy.blocked) return;
    this.leaving.set(true);
    try {
      let counterLeftOpen = false;
      if (policy.before) {
        try {
          await policy.before();
        } catch {
          counterLeftOpen = true; // le chef d'agence pourra le fermer à sa place
        }
      }
      await this.auth.logout();
      this.confirming.set(false);
      await this.router.navigateByUrl('/connexion');
      if (counterLeftOpen)
        this.toast.warning(this.t('shell.logout.counterOpenTitle'), this.t('shell.logout.counterOpenText'));
      else this.toast.success(this.t('shell.logout.doneTitle'), this.t(policy.note ? 'shell.logout.doneCounter' : 'shell.logout.doneBye'));
    } finally {
      this.leaving.set(false);
    }
  }

  /** L'interface change tout de suite ; le compte retient le choix pour ses autres appareils. */
  protected async chooseLanguage(lang: UiLanguage): Promise<void> {
    try {
      await this.profile.chooseLanguage(lang);
    } catch (e) {
      this.toast.failure(this.t('shell.language.notSaved'), e);
    }
  }
}
