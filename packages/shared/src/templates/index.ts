import { DEFAULT_PRIORITY_BONUS } from '../queue-order.ts';
import type { Sector } from '../domain.ts';
import type { SectorTemplate } from './sector-template.ts';

export type { SectorTemplate, ServiceTemplate, SectorRules } from './sector-template.ts';

/*
 * Les libellés en soussou (sus), maninka (emk) et poular (fuf) seront fournis et validés
 * par des locuteurs natifs lors du cadrage (phase 0). En attendant, seul le français est
 * renseigné : la borne affiche alors le pictogramme et le texte français.
 */

const COMMON = {
  displayNumberOnly: true as const,
  offerTimeoutSeconds: 30,
  maxCalls: 3,
};

export const BANK_TEMPLATE: SectorTemplate = {
  sector: 'BANK',
  label: 'Banque',
  services: [
    { prefix: 'C', name: { fr: 'Caisse', en: 'Cash desk' }, icon: 'cash', color: '#1f6feb', avgServiceMinutes: 4 },
    { prefix: 'O', name: { fr: 'Ouverture de compte', en: 'Open an account' }, icon: 'account-new', color: '#2da44e', avgServiceMinutes: 20 },
    { prefix: 'K', name: { fr: 'Crédit', en: 'Loans' }, icon: 'credit', color: '#bf8700', avgServiceMinutes: 25 },
    { prefix: 'R', name: { fr: 'Réclamation', en: 'Complaints' }, icon: 'complaint', color: '#cf222e', avgServiceMinutes: 10 },
  ],
  rules: {
    ...COMMON,
    priorities: ['NORMAL', 'VIP', 'ELDERLY', 'DISABLED', 'PREGNANT', 'APPOINTMENT'],
    priorityBonus: { ...DEFAULT_PRIORITY_BONUS },
    multiStepJourney: false,
    highValueThresholdGnf: 30_000_000,
  },
};

/*
 * Pas de service « Accueil » : la borne est l'accueil, le visiteur y prend son ticket ; une tuile
 * « Accueil » sur la borne n'aurait pas de sens (retour du client, 27/12/2026).
 */
export const HOSPITAL_TEMPLATE: SectorTemplate = {
  sector: 'HOSPITAL',
  label: 'Hôpital',
  services: [
    { prefix: 'U', name: { fr: 'Urgences', en: 'Emergency' }, icon: 'emergency', color: '#cf222e', avgServiceMinutes: 15 },
    { prefix: 'M', name: { fr: 'Consultation', en: 'Consultation' }, icon: 'doctor', color: '#2da44e', avgServiceMinutes: 15 },
    { prefix: 'L', name: { fr: 'Laboratoire', en: 'Laboratory' }, icon: 'lab', color: '#8250df', avgServiceMinutes: 8 },
    { prefix: 'P', name: { fr: 'Pharmacie', en: 'Pharmacy' }, icon: 'pharmacy', color: '#bf8700', avgServiceMinutes: 5 },
    { prefix: 'C', name: { fr: 'Caisse', en: 'Cash desk' }, icon: 'cash', color: '#57606a', avgServiceMinutes: 3 },
  ],
  rules: {
    ...COMMON,
    priorities: ['NORMAL', 'EMERGENCY', 'ELDERLY', 'DISABLED', 'PREGNANT', 'APPOINTMENT'],
    priorityBonus: { ...DEFAULT_PRIORITY_BONUS },
    multiStepJourney: true,
  },
};

export const CLINIC_TEMPLATE: SectorTemplate = {
  sector: 'CLINIC',
  label: 'Clinique',
  services: [
    { prefix: 'M', name: { fr: 'Consultation', en: 'Consultation' }, icon: 'doctor', color: '#2da44e', avgServiceMinutes: 20 },
    { prefix: 'L', name: { fr: 'Laboratoire', en: 'Laboratory' }, icon: 'lab', color: '#8250df', avgServiceMinutes: 8 },
    { prefix: 'C', name: { fr: 'Caisse', en: 'Cash desk' }, icon: 'cash', color: '#57606a', avgServiceMinutes: 3 },
  ],
  rules: {
    ...COMMON,
    priorities: ['NORMAL', 'EMERGENCY', 'ELDERLY', 'PREGNANT', 'APPOINTMENT'],
    priorityBonus: { ...DEFAULT_PRIORITY_BONUS, APPOINTMENT: 30 },
    multiStepJourney: true,
  },
};

export const SECTOR_TEMPLATES: Readonly<Partial<Record<Sector, SectorTemplate>>> = {
  BANK: BANK_TEMPLATE,
  HOSPITAL: HOSPITAL_TEMPLATE,
  CLINIC: CLINIC_TEMPLATE,
};
