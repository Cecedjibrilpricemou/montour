/**
 * Vocabulaire métier partagé entre l'API, l'app web, la borne et le mobile.
 * Objets `as const` plutôt qu'`enum` : compatibles avec l'exécution directe des .ts par Node.
 */

type ValueOf<T> = T[keyof T];

/**
 * Langues d'un ticket et des libellés : français, anglais, soussou, maninka (Guinée), poular
 * (Guinée). Codes ISO 639. La borne ne propose que celles de l'interface (UI_LANGUAGES).
 */
export const Language = {
  FR: 'fr',
  EN: 'en',
  SUSU: 'sus',
  MANINKA: 'emk',
  PULAR: 'fuf',
} as const;
export type Language = ValueOf<typeof Language>;
export const LANGUAGES: readonly Language[] = Object.values(Language);

/**
 * Langues de l'interface (personnel, borne, voix) : français et anglais. Les langues locales
 * ci-dessus restent dans les données, mais ne sont pas proposées tant qu'elles n'ont pas
 * leurs textes et leurs voix.
 */
export const UiLanguage = {
  FR: 'fr',
  EN: 'en',
} as const;
export type UiLanguage = ValueOf<typeof UiLanguage>;
export const UI_LANGUAGES: readonly UiLanguage[] = Object.values(UiLanguage);

/** Libellé traduit. Le français est obligatoire ; l'anglais et les langues locales servent à la borne et à la voix. */
export type I18nText = { fr: string } & Partial<Record<Exclude<Language, 'fr'>, string>>;

export const Sector = {
  BANK: 'BANK',
  HOSPITAL: 'HOSPITAL',
  CLINIC: 'CLINIC',
  RESTAURANT: 'RESTAURANT',
  ADMINISTRATION: 'ADMINISTRATION',
  TELECOM: 'TELECOM',
} as const;
export type Sector = ValueOf<typeof Sector>;

/** Rôles (slide 11 + rôles de la file). Un utilisateur peut en cumuler plusieurs. */
export const Role = {
  SUPER_ADMIN: 'SUPER_ADMIN', // éditeur du logiciel, tous clients
  ADMIN: 'ADMIN', // administrateur du client : profils, services, délais
  SUPERVISOR: 'SUPERVISOR', // chef d'agence : tableau de bord, guichets
  AGENT: 'AGENT', // guichetier, caissier, médecin, laborantin…
  RECEPTION: 'RECEPTION', // agent d'accueil
  MANAGER: 'MANAGER', // gestionnaire de clientèle (validation des gros montants)
  CUSTOMER_EXPERIENCE: 'CUSTOMER_EXPERIENCE', // plaintes
  AUDITOR: 'AUDITOR', // lecture seule et rapports
} as const;
export type Role = ValueOf<typeof Role>;

export const TicketStatus = {
  WAITING: 'WAITING', // en file
  OFFERED: 'OFFERED', // proposé à un agent, en attente de sa décision
  CALLED: 'CALLED', // appelé à l'écran et au son
  SERVING: 'SERVING', // au guichet
  ON_HOLD: 'ON_HOLD', // mis de côté (absent après 3 appels, opération en attente de validation…)
  DONE: 'DONE',
  CANCELLED: 'CANCELLED',
  NO_SHOW: 'NO_SHOW',
} as const;
export type TicketStatus = ValueOf<typeof TicketStatus>;

export const FINAL_STATUSES: readonly TicketStatus[] = [
  TicketStatus.DONE,
  TicketStatus.CANCELLED,
  TicketStatus.NO_SHOW,
];

export const TicketPriority = {
  NORMAL: 'NORMAL',
  ELDERLY: 'ELDERLY', // personnes âgées
  DISABLED: 'DISABLED', // personnes handicapées
  PREGNANT: 'PREGNANT', // femmes enceintes
  VIP: 'VIP', // client prioritaire (banque)
  APPOINTMENT: 'APPOINTMENT', // rendez-vous confirmé
  EMERGENCY: 'EMERGENCY', // urgence (hôpital / clinique) : toujours servie en premier
} as const;
export type TicketPriority = ValueOf<typeof TicketPriority>;

export const Channel = {
  KIOSK: 'KIOSK',
  RECEPTION: 'RECEPTION',
  WEB: 'WEB',
  MOBILE: 'MOBILE',
} as const;
export type Channel = ValueOf<typeof Channel>;

export const CounterStatus = {
  OPEN: 'OPEN',
  PAUSED: 'PAUSED',
  CLOSED: 'CLOSED',
} as const;
export type CounterStatus = ValueOf<typeof CounterStatus>;

export const DeviceType = {
  KIOSK: 'KIOSK',
  PRINTER: 'PRINTER',
  MAIN_DISPLAY: 'MAIN_DISPLAY',
  COUNTER_DISPLAY: 'COUNTER_DISPLAY',
  SUPERVISION_DISPLAY: 'SUPERVISION_DISPLAY',
  LED_DISPLAY: 'LED_DISPLAY',
  QR_READER: 'QR_READER',
} as const;
export type DeviceType = ValueOf<typeof DeviceType>;

/** Que faire d'un ticket rejeté par un agent (slide 3). */
export const RejectOutcome = {
  REQUEUE: 'REQUEUE',
  TRANSFER: 'TRANSFER',
  CANCEL: 'CANCEL',
} as const;
export type RejectOutcome = ValueOf<typeof RejectOutcome>;
