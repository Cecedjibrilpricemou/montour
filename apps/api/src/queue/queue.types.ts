import type {
  Channel,
  Language,
  RejectOutcome,
  TicketPriority,
} from '@qms/shared';
import type { tickets, ticketSteps, ticketEvents } from '../db/schema.js';

export type TicketRow = typeof tickets.$inferSelect;
export type TicketStepRow = typeof ticketSteps.$inferSelect;
export type TicketEventRow = typeof ticketEvents.$inferSelect;

export interface TakeTicketInput {
  agencyId: string;
  serviceId: string;
  priority?: TicketPriority;
  channel?: Channel;
  language?: Language;
  phone?: string;
}

export interface TakeTicketResult {
  ticket: TicketRow;
  /** Personnes devant (slide 1 : « 3 personnes devant vous »). */
  peopleAhead: number;
  /** Attente estimée en minutes (slide 1 : « Attente : 12 min »). */
  estimatedWaitMinutes: number;
}

export interface RejectInput {
  comment: string;
  reasonId?: string;
  outcome?: RejectOutcome;
  /** Obligatoire si `outcome` vaut TRANSFER. */
  targetServiceId?: string;
}
