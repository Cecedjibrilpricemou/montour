import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';

/** Onglets des Paramètres de l'éditeur. */
@Component({
  selector: 'app-settings-tabs',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterLinkActive],
  template: `
    <nav class="tabs" aria-label="Paramètres">
      <a routerLink="/parametres" routerLinkActive="on" [routerLinkActiveOptions]="{ exact: true }" ariaCurrentWhenActive="page">Général</a>
      <a routerLink="/parametres/secteurs" routerLinkActive="on" ariaCurrentWhenActive="page">Secteurs d’activité</a>
    </nav>
  `,
  styles: `
    .tabs { display: flex; gap: 0.25rem; margin-top: 0.9rem; border-bottom: 1px solid var(--line); }
    a {
      padding: 0.55rem 0.9rem; margin-bottom: -1px; border-bottom: 3px solid transparent;
      color: var(--ink-2); font-weight: 650; text-decoration: none;
    }
    a:hover { color: var(--ink); }
    a.on { color: var(--ink); border-bottom-color: var(--ink); }
  `,
})
export class SettingsTabs {}
