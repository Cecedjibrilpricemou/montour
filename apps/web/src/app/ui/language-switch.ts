import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import type { UiLanguage } from '@qms/shared';
import { I18n } from '../core/i18n';

/**
 * Bascule Français / English. Chaque langue s'écrit dans sa propre langue, pour être reconnue
 * par qui ne lit pas l'autre. Émet le choix ; la page décide où l'enregistrer.
 */
@Component({
  selector: 'app-language-switch',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'lang', role: 'group', '[attr.aria-label]': 'i18n.t("common.language")', '[class.dark]': 'dark()', '[class.compact]': 'compact()' },
  template: `
    @for (l of i18n.languages; track l) {
      <button type="button" [attr.lang]="l" [attr.aria-pressed]="current() === l" (click)="pick(l)">
        {{ compact() ? l.toUpperCase() : i18n.t($any('common.languageName.' + l)) }}
      </button>
    }
  `,
  styles: `
    :host { display: inline-flex; padding: 3px; border-radius: 999px; border: 1px solid var(--line); background: var(--surface); }
    button {
      min-height: 34px; padding: 0 0.9rem; border: 0; border-radius: 999px; background: transparent;
      font: inherit; font-weight: 650; font-size: var(--t-1); color: var(--ink-2); cursor: pointer;
    }
    button[aria-pressed='true'] { background: var(--ink); color: #fff; }
    button:focus-visible { outline: 3px solid var(--focus); outline-offset: 1px; }
    :host(.compact) button { padding: 0 0.7rem; }
    :host(.dark) { background: rgba(255, 255, 255, 0.08); border-color: rgba(255, 255, 255, 0.18); }
    :host(.dark) button { color: rgba(255, 255, 255, 0.75); }
    :host(.dark) button[aria-pressed='true'] { background: #fff; color: var(--ink); }
  `,
})
export class LanguageSwitch {
  protected readonly i18n = inject(I18n);
  readonly dark = input(false);
  readonly compact = input(false);
  /** Langue affichée comme choisie ; par défaut celle de l'interface (la borne passe celle du visiteur). */
  readonly value = input<UiLanguage | null>(null);
  readonly choose = output<UiLanguage>();
  protected readonly current = computed(() => this.value() ?? this.i18n.lang());

  protected pick(l: UiLanguage): void {
    if (l !== this.current()) this.choose.emit(l);
  }
}
