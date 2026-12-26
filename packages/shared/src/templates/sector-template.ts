import type { I18nText, Sector, TicketPriority } from '../domain.ts';
import type { PriorityBonus } from '../queue-order.ts';

/** Service proposé à la borne (caisse, consultation…). */
export interface ServiceTemplate {
  /** Préfixe du numéro de ticket : « C » donne C-001. Unique dans une agence. */
  prefix: string;
  name: I18nText;
  /** Nom de pictogramme (jeu d'icônes de l'app web). */
  icon: string;
  color: string;
  avgServiceMinutes: number;
  /** Nombre maximal de tickets par jour (administration). Absent = illimité. */
  dailyQuota?: number;
}

/** Règles propres à un métier (slide 4). */
export interface SectorRules {
  /** Priorités proposées à la borne ou par l'accueil. */
  priorities: TicketPriority[];
  priorityBonus: PriorityBonus;
  /** Hôpital : le même ticket passe d'un service à l'autre. */
  multiStepJourney: boolean;
  /** Aucune donnée personnelle ni diagnostic à l'écran : seulement le numéro. */
  displayNumberOnly: true;
  /** Secondes avant de proposer le ticket à un autre agent (slide 6). */
  offerTimeoutSeconds: number;
  /** Nombre d'appels avant de considérer le client absent (slide 3). */
  maxCalls: number;
  /** Banque : montant (GNF) à partir duquel le gestionnaire doit confirmer (slide 5). */
  highValueThresholdGnf?: number;
}

export interface SectorTemplate {
  sector: Sector;
  label: string;
  services: ServiceTemplate[];
  rules: SectorRules;
}
