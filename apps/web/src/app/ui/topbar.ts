import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import type { Role } from '@qms/shared';
import { AuthStore } from '../core/auth.store';
import { Icon } from './icon';

interface Destination {
  path: string;
  label: string;
  icon: string;
  roles: Role[];
}

/** Les espaces du personnel, dans l'ordre du travail : servir, piloter, paramétrer, déployer. */
const DESTINATIONS: Destination[] = [
  { path: '/agent', label: 'Poste agent', icon: 'user', roles: ['AGENT'] },
  { path: '/supervision', label: 'Supervision', icon: 'chart', roles: ['SUPERVISOR', 'ADMIN', 'RECEPTION', 'AUDITOR', 'SUPER_ADMIN'] },
  { path: '/admin', label: 'Administration', icon: 'settings', roles: ['ADMIN', 'SUPER_ADMIN'] },
  { path: '/clients', label: 'Clients', icon: 'building', roles: ['SUPER_ADMIN'] },
];

const ROLE_LABELS: Record<string, string> = {
  AGENT: 'Agent',
  SUPERVISOR: 'Chef d’agence',
  ADMIN: 'Administrateur',
  RECEPTION: 'Accueil',
  AUDITOR: 'Auditeur',
  SUPER_ADMIN: 'Super-administrateur',
};

/**
 * Bandeau commun aux postes du personnel : la marque, les espaces auxquels le rôle donne accès,
 * l'état de la connexion (projeté par la page) et le compte. Une seule ligne, bleu nuit, pour que
 * le contenu de la page reste le seul point d'attention.
 */
@Component({
  selector: 'app-topbar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterLinkActive, Icon],
  template: `
    <div class="brand" aria-hidden="true"><span class="mark">Q</span><span class="word">QMS</span></div>
    @if (links().length > 1) {
      <nav aria-label="Espaces">
        @for (d of links(); track d.path) {
          <a [routerLink]="d.path" routerLinkActive="active" ariaCurrentWhenActive="page">
            <app-icon [name]="d.icon" [size]="18" />
            <span>{{ d.label }}</span>
          </a>
        }
      </nav>
    }
    <div class="end">
      <ng-content />
      @if (user(); as u) {
        <div class="account">
          <span class="avatar" aria-hidden="true">{{ initials() }}</span>
          <span class="who">
            <span class="name">{{ u.fullName }}</span>
            <span class="role">{{ roleLabel() }}</span>
          </span>
        </div>
      }
      <button class="out" type="button" (click)="logout()" [disabled]="logoutDisabled() || leaving()" [attr.title]="logoutDisabled() ? logoutHint() : null">
        <app-icon name="logout" [size]="18" />
        <span>Déconnexion</span>
      </button>
    </div>
  `,
  styles: `
    :host {
      display: flex; align-items: center; gap: 0.5rem 1.5rem; flex-wrap: wrap;
      min-height: 56px; padding: 0.4rem clamp(0.75rem, 2.5vw, 1.75rem);
      background: var(--ink); color: #fff;
    }
    .brand { display: flex; align-items: center; gap: 0.55rem; font-weight: 800; letter-spacing: 0.04em; }
    .mark {
      display: grid; place-items: center; width: 1.9rem; height: 1.9rem; border-radius: 7px;
      background: var(--signal); color: var(--signal-ink); font-weight: 900;
    }
    nav { display: flex; gap: 0.15rem; flex-wrap: wrap; }
    nav a {
      position: relative; display: inline-flex; align-items: center; gap: 0.45rem;
      min-height: 44px; padding: 0 0.8rem; border-radius: var(--r-s);
      color: rgba(255, 255, 255, 0.72); font-weight: 650; text-decoration: none;
      transition: color 0.15s var(--ease), background-color 0.15s var(--ease);
    }
    nav a:hover { color: #fff; background: rgba(255, 255, 255, 0.08); }
    nav a.active { color: #fff; }
    nav a.active::after {
      content: ''; position: absolute; left: 0.8rem; right: 0.8rem; bottom: 4px; height: 3px; border-radius: 2px; background: var(--signal);
    }
    .end { margin-left: auto; display: flex; align-items: center; gap: 0.75rem 1rem; flex-wrap: wrap; }
    .account { display: flex; align-items: center; gap: 0.6rem; }
    .avatar {
      display: grid; place-items: center; width: 2.1rem; height: 2.1rem; border-radius: 50%;
      background: rgba(255, 255, 255, 0.14); font-weight: 750; font-size: var(--t-1);
    }
    .who { display: grid; line-height: 1.2; }
    .name { font-weight: 650; font-size: var(--t-1); }
    .role { font-size: var(--t-2); color: rgba(255, 255, 255, 0.65); }
    .out {
      display: inline-flex; align-items: center; gap: 0.4rem; min-height: 40px; padding: 0 0.75rem;
      border: 1px solid rgba(255, 255, 255, 0.25); border-radius: var(--r-s); background: transparent; color: #fff; font-weight: 650;
    }
    .out:hover:not(:disabled) { background: rgba(255, 255, 255, 0.1); }
    .out:disabled { opacity: 0.45; cursor: not-allowed; }
    :focus-visible { outline-color: var(--signal); }
    @media (max-width: 720px) {
      .who, .out span, nav a span { display: none; }
      nav a { padding: 0 0.65rem; }
    }
  `,
})
export class Topbar {
  private readonly auth = inject(AuthStore);
  private readonly router = inject(Router);

  /** Action à mener avant de se déconnecter (le poste agent ferme son guichet). */
  readonly beforeLogout = input<(() => Promise<void>) | null>(null);
  readonly logoutDisabled = input(false);
  readonly logoutHint = input('Terminez d’abord le client en cours.');

  protected readonly user = this.auth.user;
  protected readonly leaving = signal(false);
  protected readonly links = computed(() => {
    const roles = this.user()?.roles ?? [];
    return DESTINATIONS.filter((d) => d.roles.some((r) => roles.includes(r)));
  });
  protected readonly initials = computed(() =>
    (this.user()?.fullName ?? '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join(''),
  );
  protected readonly roleLabel = computed(() => {
    const roles = this.user()?.roles ?? [];
    const main = ['SUPER_ADMIN', 'ADMIN', 'SUPERVISOR', 'AUDITOR', 'RECEPTION', 'AGENT'].find((r) => roles.includes(r as Role));
    return main ? ROLE_LABELS[main] : '';
  });

  protected async logout(): Promise<void> {
    this.leaving.set(true);
    try {
      const before = this.beforeLogout();
      if (before) {
        try {
          await before();
        } catch {
          /* le chef d'agence pourra finir à sa place */
        }
      }
      await this.auth.logout();
      await this.router.navigateByUrl('/connexion');
    } finally {
      this.leaving.set(false);
    }
  }
}
