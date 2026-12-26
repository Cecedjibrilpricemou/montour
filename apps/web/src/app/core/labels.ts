import type { I18nText, Language, TicketPriority, TicketStatus } from '@qms/shared';

/**
 * Nom de chaque langue dans la langue elle-même, pour que chacun reconnaisse la sienne.
 * Les textes de la borne en soussou, maninka et poular seront fournis et validés par des
 * locuteurs natifs (phase 0) ; d'ici là, la borne affiche le français et les pictogrammes.
 */
export const LANGUAGE_NAMES: Record<Language, string> = {
  fr: 'Français',
  sus: 'Sosoxui',
  emk: 'Maninkakan',
  fuf: 'Pular',
};

export const PRIORITY_LABELS: Record<TicketPriority, string> = {
  NORMAL: 'Aucune priorité',
  ELDERLY: 'Personne âgée',
  DISABLED: 'Personne handicapée',
  PREGNANT: 'Femme enceinte',
  VIP: 'Client prioritaire',
  APPOINTMENT: 'Rendez-vous',
  EMERGENCY: 'Urgence',
};

/** Priorités que le visiteur peut choisir seul à la borne (VIP et rendez-vous : par carte ou QR). */
export const SELF_SERVICE_PRIORITIES: readonly TicketPriority[] = ['ELDERLY', 'PREGNANT', 'DISABLED', 'EMERGENCY'];

export const STATUS_LABELS: Record<TicketStatus, string> = {
  WAITING: 'En attente',
  OFFERED: 'Proposé',
  CALLED: 'Appelé',
  SERVING: 'Au guichet',
  ON_HOLD: 'Mis de côté',
  DONE: 'Terminé',
  CANCELLED: 'Annulé',
  NO_SHOW: 'Absent',
};

export const PROBLEM_LABELS: Record<string, string> = {
  PAPER_LOW: 'Papier bientôt épuisé',
  PAPER_OUT: 'Plus de papier',
  PAPER_JAM: 'Bourrage papier',
  COVER_OPEN: 'Capot ouvert',
  PRINTER_OFFLINE: 'Imprimante déconnectée',
};

export const SECTOR_LABELS: Record<string, string> = {
  BANK: 'Banque',
  HOSPITAL: 'Hôpital',
  CLINIC: 'Clinique',
};

/** Secteurs des clients, dans l'ordre des menus et des tableaux de bord. */
export const SECTORS = ['BANK', 'HOSPITAL', 'CLINIC'] as const;
export type ClientSector = (typeof SECTORS)[number];

export const SECTOR_PLURAL: Record<ClientSector, string> = {
  BANK: 'Banques',
  HOSPITAL: 'Hôpitaux',
  CLINIC: 'Cliniques',
};

/** Pictogramme de chaque secteur (menu, tableau de bord, monogramme des clients). */
export const SECTOR_ICONS: Record<ClientSector, string> = {
  BANK: 'bank',
  HOSPITAL: 'hospital',
  CLINIC: 'stethoscope',
};

export const ROLE_LABELS: Record<string, string> = {
  SUPER_ADMIN: 'Super-administrateur',
  ADMIN: 'Administrateur',
  SUPERVISOR: "Chef d'agence",
  AGENT: 'Agent',
  RECEPTION: 'Accueil',
  MANAGER: 'Gestionnaire',
  CUSTOMER_EXPERIENCE: 'Expérience client',
  AUDITOR: 'Audit',
};

export const DEVICE_TYPE_LABELS: Record<string, string> = {
  KIOSK: 'Borne tactile',
  PRINTER: 'Imprimante',
  MAIN_DISPLAY: 'Grand écran d’appel',
  COUNTER_DISPLAY: 'Écran de guichet',
  SUPERVISION_DISPLAY: 'Écran de supervision',
  LED_DISPLAY: 'Afficheur LED',
  QR_READER: 'Lecteur QR',
};

/** Libellé dans la langue choisie, ou en français à défaut. */
export function tr(text: I18nText, lang: Language): string {
  return (lang !== 'fr' && text[lang]) || text.fr;
}

export function minutes(n: number): string {
  return `${n.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} min`;
}
