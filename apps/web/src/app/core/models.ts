/** Types des réponses de l'API (voir Swagger : /api/docs). */
import type { I18nText, Language, Role, TicketPriority, TicketStatus } from '@qms/shared';

export interface User {
  id: string;
  email: string;
  fullName: string;
  roles: Role[];
  organizationId: string | null;
  agencyId: string | null;
  active: boolean;
}

export interface Agency {
  id: string;
  organizationId: string;
  organizationName: string;
  sector: 'BANK' | 'HOSPITAL' | 'CLINIC';
  code: string;
  name: string;
  kioskLocked: boolean;
}

export interface KioskService {
  id: string;
  prefix: string;
  name: I18nText;
  icon: string;
  color: string;
}

export interface KioskConfig {
  agencyId: string;
  agencyName: string;
  services: KioskService[];
  priorities: TicketPriority[];
  languages: Language[];
}

export interface TicketReceipt {
  id: string;
  number: string;
  serviceId: string;
  serviceName: string;
  priority: TicketPriority;
  peopleAhead: number;
  estimatedWaitMinutes: number;
  createdAt: string;
}

export interface Ticket {
  id: string;
  agencyId: string;
  number: string;
  serviceId: string;
  priority: TicketPriority;
  status: TicketStatus;
  language: Language;
  callCount: number;
  counterId: string | null;
  agentId: string | null;
  offeredToUserId: string | null;
  offerExpiresAt: string | null;
  createdAt: string;
  calledAt: string | null;
  servingAt: string | null;
  closedAt: string | null;
}

export interface Call {
  ticketId: string;
  number: string;
  counterLabel: string;
  serviceName: string;
  calledAt: string;
  callCount?: number;
}

export interface DisplayState {
  current: Call | null;
  recent: Call[];
}

export interface Counter {
  id: string;
  agencyId: string;
  label: string;
  status: 'OPEN' | 'PAUSED' | 'CLOSED';
  currentAgentId: string | null;
  serviceIds: string[];
}

export interface CounterDisplayState {
  label: string;
  status: 'OPEN' | 'PAUSED' | 'CLOSED';
  current: Call | null;
}

export interface RejectReason {
  id: string;
  label: string;
}

export interface ServiceStats {
  serviceDay?: string;
  serviceId: string;
  prefix: string;
  name: string;
  waiting?: number;
  issued: number;
  served: number;
  noShow: number;
  cancelled: number;
  transferred: number;
  avgWaitMinutes: number;
  avgServiceMinutes: number;
}

export interface AgentStats {
  agentId: string;
  fullName: string;
  served: number;
  rejected: number;
  ignored: number;
  noShow: number;
  avgServiceMinutes: number;
}

export interface Dashboard {
  agencyId: string;
  agencyName: string;
  serviceDay: string;
  generatedAt: string;
  waiting: number;
  inService: number;
  served: number;
  noShow: number;
  cancelled: number;
  avgWaitMinutes: number;
  avgServiceMinutes: number;
  counters: { open: number; paused: number; closed: number };
  services: ServiceStats[];
  agents: AgentStats[];
}

export interface Device {
  id: string;
  agencyId: string;
  type: string;
  name: string;
  lastSeenAt: string | null;
  state: Record<string, unknown> | null;
  online: boolean;
  problems: string[];
}

/** État de l'envoi vers le serveur central (serveur d'agence). */
export interface SyncStatus {
  mode: 'agency' | 'cloud';
  enabled: boolean;
  pending: number;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
}

export interface ServiceAdmin {
  id: string;
  agencyId: string;
  prefix: string;
  name: I18nText;
  icon: string;
  color: string;
  avgServiceMinutes: number;
  dailyQuota: number | null;
  active: boolean;
  sortOrder: number;
}
