import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { I18n } from '../core/i18n';

/** Onglets des Paramètres de l'éditeur. */
@Component({
  selector: 'app-settings-tabs',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterLinkActive],
  template: `
    <nav class="tabs" [attr.aria-label]="t('settings.tabs')">
      <a routerLink="/parametres" routerLinkActive="on" [routerLinkActiveOptions]="{ exact: true }" ariaCurrentWhenActive="page">{{ t('settings.tab.general') }}</a>
      <a routerLink="/parametres/secteurs" routerLinkActive="on" ariaCurrentWhenActive="page">{{ t('settings.tab.sectors') }}</a>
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
export class SettingsTabs {
  protected readonly t = inject(I18n).t;
}
