import type { Agency, Counter, ServiceAdmin, User } from '../../core/models';

export const AGENCY: Agency = {
  id: 'a1',
  organizationId: 'o1',
  organizationName: 'Banque de démonstration',
  sector: 'BANK',
  code: 'KAL',
  name: 'Agence de Kaloum',
  kioskLocked: false,
  counterAgentDisplay: 'NONE',
};

export const svc = (id: string, prefix: string, fr: string, over: Partial<ServiceAdmin> = {}): ServiceAdmin => ({
  id,
  agencyId: 'a1',
  prefix,
  name: { fr },
  icon: 'cash',
  color: '#1f6feb',
  avgServiceMinutes: 5,
  dailyQuota: null,
  active: true,
  sortOrder: 0,
  ...over,
});

export const SERVICES: ServiceAdmin[] = [svc('s-c', 'C', 'Caisse'), svc('s-k', 'K', 'Crédit', { avgServiceMinutes: 20 })];

export const COUNTERS: Counter[] = [
  { id: 'c1', agencyId: 'a1', label: 'Guichet 1', status: 'OPEN', currentAgentId: 'u2', serviceIds: ['s-c'] },
  { id: 'c2', agencyId: 'a1', label: 'Guichet 2', status: 'CLOSED', currentAgentId: null, serviceIds: ['s-c', 's-k'] },
];

export const user = (id: string, fullName: string, over: Partial<User> = {}): User => ({
  id,
  email: `${id}@banque.demo`,
  fullName,
  roles: ['AGENT'],
  organizationId: 'o1',
  agencyId: 'a1',
  active: true,
  ...over,
});
