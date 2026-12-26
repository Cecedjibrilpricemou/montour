import { DEFAULT_SECTORS } from '@qms/shared';
import type { Sector } from '../app/core/models';

/** Secteurs tels que les renvoie `GET /api/sectors` : banque, hôpital, clinique. */
export function sectorsFixture(over: Partial<Record<string, Partial<Sector>>> = {}): Sector[] {
  return DEFAULT_SECTORS.map((s) => ({
    code: s.code,
    label: s.label,
    plural: s.plural,
    icon: s.icon,
    color: s.color,
    services: s.services.map((x) => ({ prefix: x.prefix, name: x.name, icon: x.icon, color: x.color, avgServiceMinutes: x.avgServiceMinutes })),
    documents: [...s.documents],
    multiStepJourney: s.rules.multiStepJourney,
    priorities: [...s.rules.priorities],
    active: true,
    builtIn: true,
    clients: 0,
    ...over[s.code],
  }));
}

/** Un secteur ajouté par l'éditeur. */
export const ECOLE: Sector = {
  code: 'ECOLE',
  label: 'École',
  plural: 'Écoles',
  icon: 'school',
  color: '#1b7a4b',
  services: [
    { prefix: 'I', name: { fr: 'Inscription' }, icon: 'file', color: '#2c55b8', avgServiceMinutes: 15 },
    { prefix: 'F', name: { fr: 'Paiement des frais' }, icon: 'cash', color: '#8a6a00', avgServiceMinutes: 5 },
  ],
  documents: [
    { code: 'AUTORISATION_D_OUVERTURE', label: 'Autorisation d’ouverture', hint: 'Délivrée par le ministère.', required: true },
    { code: 'LISTE_DES_SITES', label: 'Liste des sites', hint: '', required: false },
  ],
  multiStepJourney: false,
  priorities: ['NORMAL', 'ELDERLY', 'DISABLED'],
  active: true,
  builtIn: false,
  clients: 0,
};
