import { CLIENT_DOCUMENTS, type ClientDocument } from './client-documents.ts';
import type { TicketPriority } from './domain.ts';
import { DEFAULT_PRIORITY_BONUS } from './queue-order.ts';
import { SECTOR_TEMPLATES, type SectorRules, type ServiceTemplate } from './templates/index.ts';

/**
 * Secteur d'activité des clients (banque, hôpital, école…). Les trois secteurs pilotes sont fournis
 * ci-dessous ; l'éditeur en ajoute ou les modifie depuis Paramètres → Secteurs, et ses changements
 * sont gardés en base. Un nouveau client reçoit une copie des règles et des services de son secteur.
 */
export interface SectorDefinition {
  /** Identifiant stable, enregistré avec chaque client (`BANK`, `ECOLE`…). */
  code: string;
  /** Au singulier : « Banque ». */
  label: string;
  /** Au pluriel, pour les menus et les tableaux de bord : « Banques ». */
  plural: string;
  /** Pictogramme, parmi `SECTOR_ICONS`. */
  icon: string;
  /** Teinte du secteur (#rrggbb) : tuiles, monogrammes des clients. */
  color: string;
  /** Services créés dans chaque nouvelle agence d'un client du secteur. */
  services: ServiceTemplate[];
  rules: SectorRules;
  /** Pièces du dossier demandées à un client du secteur. */
  documents: ClientDocument[];
}

/** Pictogrammes proposés pour un secteur. */
export const SECTOR_ICONS = ['bank', 'hospital', 'stethoscope', 'school', 'landmark', 'store', 'briefcase', 'building'] as const;

/** Pictogrammes proposés pour un service (borne). */
export const SERVICE_ICONS = [
  'reception',
  'cash',
  'account-new',
  'credit',
  'complaint',
  'emergency',
  'doctor',
  'lab',
  'pharmacy',
  'file',
  'id-card',
  'users',
  'mail',
  'ticket',
] as const;

/** Priorités qu'un secteur peut proposer, en plus de « aucune priorité ». */
export const SECTOR_PRIORITIES: readonly TicketPriority[] = ['ELDERLY', 'DISABLED', 'PREGNANT', 'VIP', 'APPOINTMENT', 'EMERGENCY'];

const docs = (code: 'BANK' | 'HOSPITAL' | 'CLINIC') => [...(CLIENT_DOCUMENTS[code] ?? [])];
const base = (code: 'BANK' | 'HOSPITAL' | 'CLINIC') => {
  const t = SECTOR_TEMPLATES[code]!;
  return { code, label: t.label, services: t.services, rules: t.rules, documents: docs(code) };
};

/** Secteurs fournis avec la plateforme, dans l'ordre des menus. */
export const DEFAULT_SECTORS: readonly SectorDefinition[] = [
  { ...base('BANK'), plural: 'Banques', icon: 'bank', color: '#0f6e8c' },
  { ...base('HOSPITAL'), plural: 'Hôpitaux', icon: 'hospital', color: '#c0122c' },
  { ...base('CLINIC'), plural: 'Cliniques', icon: 'stethoscope', color: '#7b3fa0' },
];

/** Texte → identifiant : majuscules sans accents, mots reliés par « _ ». */
function slug(text: string, max: number): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, max)
    .replace(/_+$/, '');
}

/** Code d'un nouveau secteur tiré de son nom : « École » → `ECOLE`. */
export function sectorCode(label: string): string {
  return slug(label, 24);
}

/** Code d'une pièce tiré de son libellé. */
export function documentCode(label: string): string {
  return slug(label, 40);
}

/** Règles d'un nouveau secteur : numéro seul à l'écran, relance à 30 s, 3 appels. */
export function defaultRules(input: { multiStepJourney?: boolean; priorities?: readonly TicketPriority[] } = {}): SectorRules {
  const chosen = input.priorities ?? ['ELDERLY', 'DISABLED', 'PREGNANT'];
  return {
    displayNumberOnly: true,
    offerTimeoutSeconds: 30,
    maxCalls: 3,
    priorities: ['NORMAL', ...SECTOR_PRIORITIES.filter((p) => chosen.includes(p))],
    priorityBonus: { ...DEFAULT_PRIORITY_BONUS },
    multiStepJourney: input.multiStepJourney ?? false,
  };
}
