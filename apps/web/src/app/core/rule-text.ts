import type { UiLanguage } from '@qms/shared';
import { translate, translateFr, type I18nKey } from './i18n';

/** Messages des règles de saisie partagées (@qms/shared, en français), et leur clé de traduction. */
const RULE_KEYS: I18nKey[] = [
  'rule.name.empty',
  'rule.name.chars',
  'rule.name.long',
  'rule.name.words',
  'rule.email.empty',
  'rule.email.invalid',
  'rule.phone',
];

/**
 * Message d'une règle partagée (écrit en français par @qms/shared et par le serveur) dans la langue
 * de l'interface ; un message inconnu est rendu tel quel.
 */
export function ruleText(lang: UiLanguage, message: string | null): string | null {
  if (!message || lang === 'fr') return message;
  const key = RULE_KEYS.find((k) => translateFr(k) === message);
  return key ? translate(lang, key) : message;
}

/** Écart d'arrivée (« à l’heure », « en avance de 1 h 58 min », « en retard de 25 min ») traduit. */
export function gapText(lang: UiLanguage, gap: string): string {
  if (lang === 'fr') return gap;
  if (gap === 'à l’heure') return translate(lang, 'visitors.gap.onTime');
  const early = /^en avance de (.+)$/.exec(gap);
  if (early) return translate(lang, 'visitors.gap.early', { d: early[1]! });
  const late = /^en retard de (.+)$/.exec(gap);
  if (late) return translate(lang, 'visitors.gap.late', { d: late[1]! });
  return gap;
}
