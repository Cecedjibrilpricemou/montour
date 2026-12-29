import type { I18nText, Language, TicketPriority } from '@qms/shared';

/**
 * Nom de chaque langue dans la langue elle-même, pour que chacun reconnaisse la sienne.
 * Les textes de la borne en soussou, maninka et poular seront fournis et validés par des
 * locuteurs natifs (phase 0) ; d'ici là, la borne affiche le français et les pictogrammes.
 */
export const LANGUAGE_NAMES: Record<Language, string> = {
  fr: 'Français',
  en: 'English',
  sus: 'Sosoxui',
  emk: 'Maninkakan',
  fuf: 'Pular',
};

/** Priorités que le visiteur peut choisir seul à la borne (VIP et rendez-vous : par carte ou QR). */
export const SELF_SERVICE_PRIORITIES: readonly TicketPriority[] = ['ELDERLY', 'PREGNANT', 'DISABLED', 'EMERGENCY'];

/** Libellé dans la langue choisie, ou en français à défaut. */
export function tr(text: I18nText, lang: Language): string {
  return (lang !== 'fr' && text[lang]) || text.fr;
}
