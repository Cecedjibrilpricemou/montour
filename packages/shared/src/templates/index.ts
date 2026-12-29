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
    { prefix: 'C', name: { fr: 'Caisse' }, icon: 'cash', color: '#1f6feb', avgServiceMinutes: 4 },
    { prefix: 'O', name: { fr: 'Ouverture de compte' }, icon: 'account-new', color: '#2da44e', avgServiceMinutes: 20 },
    { prefix: 'K', name: { fr: 'Crédit' }, icon: 'credit', color: '#bf8700', avgServiceMinutes: 25 },
    { prefix: 'R', name: { fr: 'Réclamation' }, icon: 'complaint', color: '#cf222e', avgServiceMinutes: 10 },
  ],
  rules: {
    ...COMMON,
    priorities: ['NORMAL', 'VIP', 'ELDERLY', 'DISABLED', 'PREGNANT', 'APPOINTMENT'],
    priorityBonus: { ...DEFAULT_PRIORITY_BONUS },
    multiStepJourney: false,
    highValueThresholdGnf: 30_000_000,
  },
};

export const HOSPITAL_TEMPLATE: SectorTemplate = {
  sector: 'HOSPITAL',
  label: 'Hôpital',
  services: [
    { prefix: 'A', name: { fr: 'Accueil' }, icon: 'reception', color: '#1f6feb', avgServiceMinutes: 3 },
    { prefix: 'U', name: { fr: 'Urgences' }, icon: 'emergency', color: '#cf222e', avgServiceMinutes: 15 },
    { prefix: 'M', name: { fr: 'Consultation' }, icon: 'doctor', color: '#2da44e', avgServiceMinutes: 15 },
    { prefix: 'L', name: { fr: 'Laboratoire' }, icon: 'lab', color: '#8250df', avgServiceMinutes: 8 },
    { prefix: 'P', name: { fr: 'Pharmacie' }, icon: 'pharmacy', color: '#bf8700', avgServiceMinutes: 5 },
    { prefix: 'C', name: { fr: 'Caisse' }, icon: 'cash', color: '#57606a', avgServiceMinutes: 3 },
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
    { prefix: 'A', name: { fr: 'Accueil' }, icon: 'reception', color: '#1f6feb', avgServiceMinutes: 3 },
    { prefix: 'M', name: { fr: 'Consultation' }, icon: 'doctor', color: '#2da44e', avgServiceMinutes: 20 },
    { prefix: 'L', name: { fr: 'Laboratoire' }, icon: 'lab', color: '#8250df', avgServiceMinutes: 8 },
    { prefix: 'C', name: { fr: 'Caisse' }, icon: 'cash', color: '#57606a', avgServiceMinutes: 3 },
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
