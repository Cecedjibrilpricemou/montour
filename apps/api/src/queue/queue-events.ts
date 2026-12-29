import { Injectable } from '@nestjs/common';
import { Subject } from 'rxjs';
import type { VisitStatus } from '@qms/shared';
import type { TicketRow } from './queue.types.js';

/**
 * Événements émis **après** validation de la transaction en base.
 * La passerelle Socket.IO s'y abonne ; le service de file reste testable sans réseau.
 */
export type QueueEvent =
  | { type: 'ticket.updated'; agencyId: string; ticket: TicketRow }
  | {
      type: 'ticket.offered';
      agencyId: string;
      ticket: TicketRow;
      agentId: string;
    }
  | {
      type: 'ticket.called';
      agencyId: string;
      ticket: TicketRow;
      counterLabel: string;
      serviceName: string;
      serviceColor: string;
    }
  | { type: 'queue.changed'; agencyId: string }
  /** Visites (slides 7 et 8) : alerte à l'hôte (salle `agent:<userId>`) ; changement pour l'accueil. */
  | { type: 'visit.alert'; userId: string; visitId: string; title: string; reminder: boolean }
  | { type: 'visit.updated'; agencyId: string; visitId: string; status: VisitStatus }
  | {
      type: 'device.alert';
      agencyId: string;
      device: { id: string; name: string; type: string };
      problems: string[];
    };

@Injectable()
export class QueueEvents {
  private readonly subject = new Subject<QueueEvent>();
  readonly events$ = this.subject.asObservable();

  emit(events: QueueEvent[]): void {
    for (const e of events) this.subject.next(e);
  }
}
