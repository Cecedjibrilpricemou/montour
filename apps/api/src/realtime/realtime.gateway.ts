import { Logger, type OnModuleDestroy } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { WebSocketGateway, WebSocketServer, type OnGatewayInit } from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import type { Subscription } from 'rxjs';
import { RealtimeEvent, type TicketCalledPayload } from '@qms/shared';
import type { AuthUser } from '../auth/auth.types.js';
import { QueueEvents } from '../queue/queue-events.js';
import type { TicketRow } from '../queue/queue.types.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Ce qui part sur le réseau : jamais le téléphone ni la liste des agents ayant refusé. */
export function publicTicket(t: TicketRow) {
  const { phone: _p, declinedBy: _d, ...rest } = t;
  return rest;
}

/**
 * Passerelle temps réel. Salles :
 * - `agent:<userId>`   : propositions de tickets à l'agent (connexion avec jeton) ;
 * - `agency:<id>`      : mises à jour de la file (personnel connecté) ;
 * - `display:<id>`     : grand écran et écrans de guichet (connexion avec `agencyId`, sans compte).
 */
@WebSocketGateway({ cors: { origin: true } })
export class RealtimeGateway implements OnGatewayInit, OnModuleDestroy {
  private readonly logger = new Logger(RealtimeGateway.name);
  private sub?: Subscription;

  @WebSocketServer()
  server: Server;

  constructor(
    private readonly jwt: JwtService,
    private readonly events: QueueEvents,
  ) {}

  afterInit(server: Server) {
    server.use(async (socket: Socket, next) => {
      try {
        await this.authenticate(socket);
        next();
      } catch (e) {
        next(e instanceof Error ? e : new Error('Connexion refusée'));
      }
    });
    this.sub = this.events.events$.subscribe((e) => {
      switch (e.type) {
        case 'ticket.offered':
          this.server.to(`agent:${e.agentId}`).emit(RealtimeEvent.TICKET_OFFERED, publicTicket(e.ticket));
          break;
        case 'ticket.called': {
          const payload: TicketCalledPayload = {
            ticketId: e.ticket.id,
            number: e.ticket.number,
            counterLabel: e.counterLabel,
            serviceName: e.serviceName,
            callCount: e.ticket.callCount,
            calledAt: (e.ticket.calledAt ?? new Date()).toISOString(),
          };
          this.server.to([`display:${e.agencyId}`, `agency:${e.agencyId}`]).emit(RealtimeEvent.TICKET_CALLED, payload);
          break;
        }
        case 'ticket.updated':
          this.server.to(`agency:${e.agencyId}`).emit(RealtimeEvent.TICKET_UPDATED, publicTicket(e.ticket));
          break;
        case 'queue.changed':
          this.server
            .to([`agency:${e.agencyId}`, `display:${e.agencyId}`])
            .emit(RealtimeEvent.QUEUE_CHANGED, { agencyId: e.agencyId });
          break;
      }
    });
  }

  onModuleDestroy() {
    this.sub?.unsubscribe();
  }

  private async authenticate(socket: Socket) {
    const { token, agencyId } = (socket.handshake.auth ?? {}) as { token?: string; agencyId?: string };
    if (token) {
      let user: AuthUser;
      try {
        user = await this.jwt.verifyAsync<AuthUser>(token);
      } catch {
        throw new Error('Jeton invalide ou expiré');
      }
      socket.data.user = user;
      await socket.join(`agent:${user.sub}`);
      if (user.agencyId) await socket.join(`agency:${user.agencyId}`);
      return;
    }
    if (agencyId && UUID.test(agencyId)) {
      await socket.join(`display:${agencyId}`);
      return;
    }
    this.logger.warn(`Connexion refusée : ni jeton ni agence (${socket.handshake.address})`);
    throw new Error('Jeton ou agence requis');
  }
}
