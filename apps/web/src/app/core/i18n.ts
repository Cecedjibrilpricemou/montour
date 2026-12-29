import { computed, DOCUMENT, effect, inject, Injectable, signal } from '@angular/core';
import { UI_LANGUAGES, type UiLanguage } from '@qms/shared';
import { EN } from './i18n/en';
import { FR, type I18nKey } from './i18n/fr';

export type { I18nKey } from './i18n/fr';
export type Params = Record<string, string | number>;

const DICTIONARIES: Record<UiLanguage, Record<I18nKey, string>> = { fr: FR, en: EN };
export const LOCALES: Record<UiLanguage, string> = { fr: 'fr-FR', en: 'en-GB' };
/** Dernière langue choisie sur ce poste (avant la connexion, et hors ligne). */
export const LANGUAGE_KEY = 'montour.langue';

function isUiLanguage(v: unknown): v is UiLanguage {
  return typeof v === 'string' && (UI_LANGUAGES as readonly string[]).includes(v);
}

function stored(): UiLanguage {
  try {
    const v = globalThis.localStorage?.getItem(LANGUAGE_KEY);
    return isUiLanguage(v) ? v : 'fr';
  } catch {
    return 'fr';
  }
}

/** Remplace `{nom}` par la valeur ; une valeur absente laisse le repère visible (repérable en test). */
export function format(text: string, params?: Params): string {
  return params ? text.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m)) : text;
}

export type Translate = (key: I18nKey, params?: Params) => string;

/** Texte de la clé dans la langue donnée (le français à défaut). */
export function translate(lang: UiLanguage, key: I18nKey, params?: Params): string {
  return format(DICTIONARIES[lang]?.[key] ?? FR[key] ?? key, params);
}

/** Pluriel : `{base}.one` pour 1 (et 0 en français), `{base}.other` sinon ; `{n}` est fourni. */
export function plural(lang: UiLanguage, base: string, n: number, params?: Params): string {
  const one = lang === 'fr' ? n <= 1 : n === 1;
  return translate(lang, `${base}.${one ? 'one' : 'other'}` as I18nKey, { n, ...params });
}

/** Traduction française, pour les fonctions appelées hors d'un écran (et leurs tests). */
export const translateFr: Translate = (key, params) => format(FR[key], params);
/** Traduction anglaise, pour les mêmes usages. */
export const translateEn: Translate = (key, params) => translate('en', key, params);

/**
 * Langue de l'interface (français ou anglais) : tout le texte passe par `t()`, qui lit la langue
 * courante ; la changer réaffiche immédiatement chaque écran. Retenue sur ce poste ; pour une
 * personne connectée, celle de son compte (ProfileStore) prime.
 */
@Injectable({ providedIn: 'root' })
export class I18n {
  private readonly doc = inject(DOCUMENT);
  readonly lang = signal<UiLanguage>(stored());
  readonly locale = computed(() => LOCALES[this.lang()]);
  readonly languages = UI_LANGUAGES;
  /** La langue a été choisie sur la page de connexion : elle sera enregistrée sur le compte. */
  chosenBeforeLogin = false;

  constructor() {
    effect(() => {
      const l = this.lang();
      this.doc.documentElement.lang = l;
      try {
        globalThis.localStorage?.setItem(LANGUAGE_KEY, l);
      } catch {
        /* stockage indisponible : la langue vaut pour cette visite */
      }
    });
  }

  /** Texte de la clé dans la langue courante (le français à défaut). */
  readonly t = (key: I18nKey, params?: Params): string => translate(this.lang(), key, params);

  /** Pluriel : `{base}.one` pour 1 (et 0 en français), `{base}.other` sinon ; `{n}` est fourni. */
  readonly tn = (base: string, n: number, params?: Params): string => plural(this.lang(), base, n, params);

  use(lang: UiLanguage): void {
    if (isUiLanguage(lang)) this.lang.set(lang);
  }

  /** Date ou heure lisible dans la langue courante. */
  date(value: string | number | Date, options: Intl.DateTimeFormatOptions): string {
    return new Intl.DateTimeFormat(this.locale(), options).format(new Date(value));
  }
}
