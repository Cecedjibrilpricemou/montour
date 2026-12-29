import { computed, inject, Injectable, signal } from '@angular/core';
import type { UiLanguage } from '@qms/shared';
import { type I18nKey, LOCALES, type Params, plural, translate } from './i18n';
import { KioskVoice } from './kiosk-voice';

/**
 * Langue du visiteur à la borne : textes, voix et ticket. Distincte de la langue du personnel
 * (I18n) : chaque visiteur choisit la sienne, et la borne revient au français à l'accueil.
 * Fournie par la page de la borne, partagée avec ses panneaux (rendez-vous, sans rendez-vous).
 */
@Injectable()
export class KioskLanguage {
  private readonly voice = inject(KioskVoice);
  readonly lang = signal<UiLanguage>('fr');
  readonly locale = computed(() => LOCALES[this.lang()]);

  readonly t = (key: I18nKey, params?: Params): string => translate(this.lang(), key, params);
  readonly tn = (base: string, n: number, params?: Params): string => plural(this.lang(), base, n, params);

  use(lang: UiLanguage): void {
    this.lang.set(lang);
    this.voice.use(lang);
  }
}
