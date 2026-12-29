import { Logger, type OnModuleDestroy } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  type OnGatewayInit,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import type { Subscription } from 'rxjs';
import { RealtimeEvent, type TicketCalledPayload } from '@qms/shared';
import type { AuthUser } from '../auth/auth.types.js';
import { AccessService } from '../auth/access.service.js';
import { SessionsService, sessionKey } from '../auth/sessions.service.js';
import { SESSION_COOKIE, readCookie, sameOrigin } from '../auth/cookies.js';
import { QueueEvents } from '../queue/queue-events.js';
import { DevicesService } from '../devices/devices.service.js';
import { FORCED_LOCK_MESSAGE, kioskLockForced } from '../devices/kiosk-lock.js';
import { ConfigService } from '@nestjs/config';
import { InjectDb, type Db } from '../db/db.module.js';
import { agencies } from '../db/schema.js';
import { eq } from 'drizzle-orm';
import type { TicketRow } from '../queue/queue.types.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Ce qui part sur le réseau : jamais le téléphone ni la liste des agents ayant refusé. */
export function publicTicket(t: TicketRow) {
  const { phone: _p, declinedBy: _d, ...rest } = t;
  return rest;
}

/**
 * Passerelle temps réel. Salles :
 * - `agent:<userId>`   : propositions de tickets à l'agent (personnel connecté) ;
 * - `agency:<id>`      : mises à jour de la file (personnel connecté). Le personnel rattaché
 *                        à une agence la rejoint d'office ; un administrateur du client choisit
 *                        l'agence suivie avec le message `agency.watch` ;
 * - `display:<id>`     : grand écran et écrans de guichet (jeton d'équipement `deviceToken`, ou
 *                        `agencyId` seul si l'agence n'est pas verrouillée).
 */
// Pas de CORS : les pages sont servies par le même serveur.
@WebSocketGateway()
export class RealtimeGateway implements OnGatewayInit, OnModuleDestroy {
  private readonly logger = new Logger(RealtimeGateway.name);
  private sub?: Subscription;
  private revokedSub?: Subscription;

  @WebSocketServer()
  server: Server;

  constructor(
    private readonly sessions: SessionsService,
    private readonly events: QueueEvents,
    private readonly devices: DevicesService,
    private readonly access: AccessService,
    @InjectDb() private readonly db: Db,
    private readonly config: ConfigService,
  ) {}

  /**
   * Suivre une agence (supervision) : quitte l'agence suivie auparavant, après contrôle d'accès.
   * Réponse (accusé de réception) : `{ ok: true }` ou `{ ok: false, error }`.
   */
  @SubscribeMessage('agency.watch')
  async watch(
    @ConnectedSocket() socket: Socket,
    @MessageBody() body: { agencyId?: string },
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    const user = socket.data.user as AuthUser | undefined;
    const agencyId = body?.agencyId;
    if (!user) return { ok: false, error: 'Réservé au personnel connecté' };
    if (!agencyId || !UUID.test(agencyId))
      return { ok: false, error: 'Agence invalide' };
    try {
      await this.access.assertAgency(user, agencyId);
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Accès refusé' };
    }
    for (const room of socket.rooms) {
      if (room.startsWith('agency:') && room !== `agency:${agencyId}`)
        await socket.leave(room);
    }
    await socket.join(`agency:${agencyId}`);
    return { ok: true };
  }

  afterInit(server: Server) {
    server.use(async (socket: Socket, next) => {
      try {
        await this.authenticate(socket);
        next();
      } catch (e) {
        next(e instanceof Error ? e : new Error('Connexion refusée'));
      }
    });
    // Sessions révoquées (compte désactivé, mot de passe changé) : on coupe aussi le temps réel.
    this.revokedSub = this.sessions.revoked$.subscribe((userId) => {
      this.server.in(`agent:${userId}`).disconnectSockets(true);
    });
    // Un appareil déconnecté depuis « Mon profil » : seule sa connexion tombe.
    this.revokedSub.add(
      this.sessions.sessionsClosed$.subscribe((keys) => {
        for (const k of keys) this.server.in(`session:${k}`).disconnectSockets(true);
      }),
    );
    this.sub = this.events.events$.subscribe((e) => {
      switch (e.type) {
        case 'ticket.offered':
          this.server
            .to(`agent:${e.agentId}`)
            .emit(RealtimeEvent.TICKET_OFFERED, publicTicket(e.ticket));
          break;
        case 'ticket.called': {
          const payload: TicketCalledPayload = {
            ticketId: e.ticket.id,
            number: e.ticket.number,
            counterLabel: e.counterLabel,
            serviceName: e.serviceName,
            serviceColor: e.serviceColor,
            language: e.ticket.language,
            callCount: e.ticket.callCount,
            calledAt: (e.ticket.calledAt ?? new Date()).toISOString(),
          };
          this.server
            .to([`display:${e.agencyId}`, `agency:${e.agencyId}`])
            .emit(RealtimeEvent.TICKET_CALLED, payload);
          break;
        }
        case 'ticket.updated':
          this.server
            .to(`agency:${e.agencyId}`)
            .emit(RealtimeEvent.TICKET_UPDATED, publicTicket(e.ticket));
          break;
        case 'device.alert':
          this.server
            .to(`agency:${e.agencyId}`)
            .emit(RealtimeEvent.DEVICE_ALERT, {
              device: e.device,
              problems: e.problems,
            });
          break;
        case 'queue.changed':
          this.server
            .to([`agency:${e.agencyId}`, `display:${e.agencyId}`])
            .emit(RealtimeEvent.QUEUE_CHANGED, { agencyId: e.agencyId });
          break;
        // Visites : l'hôte est alerté sur toutes ses sessions ; l'accueil voit les statuts bouger.
        case 'visit.alert':
          this.server
            .to(`agent:${e.userId}`)
            .emit(RealtimeEvent.VISIT_ALERT, { visitId: e.visitId, title: e.title, reminder: e.reminder });
          break;
        case 'visit.updated':
          this.server
            .to(`agency:${e.agencyId}`)
            .emit(RealtimeEvent.VISIT_UPDATED, { visitId: e.visitId, status: e.status });
          break;
      }
    });
  }

  onModuleDestroy() {
    this.sub?.unsubscribe();
    this.revokedSub?.unsubscribe();
  }

  /**
   * Trois sortes de connexions :
   * - équipement enregistré (`auth.deviceToken`) : écrans d'appel et bornes ;
   * - affichage public d'une agence non verrouillée (`auth.agencyId`) ;
   * - personnel : cookie de session `qms_session`, envoyé par le navigateur avec la poignée de main.
   */
  private async authenticate(socket: Socket) {
    const { agencyId, deviceToken } = (socket.handshake.auth ?? {}) as {
      agencyId?: string;
      deviceToken?: string;
    };
    if (deviceToken) {
      const device = await this.devices.authenticate(deviceToken);
      if (!device) throw new Error('Équipement inconnu ou retiré');
      socket.data.device = { id: device.id, agencyId: device.agencyId };
      await socket.join(`display:${device.agencyId}`);
      return;
    }
    if (agencyId && UUID.test(agencyId)) {
      if (kioskLockForced(this.config)) throw new Error(FORCED_LOCK_MESSAGE);
      const [agency] = await this.db
        .select({ locked: agencies.kioskLocked })
        .from(agencies)
        .where(eq(agencies.id, agencyId));
      if (!agency) throw new Error('Agence inconnue');
      if (agency.locked)
        throw new Error("Agence verrouillée : jeton d'équipement requis");
      await socket.join(`display:${agencyId}`);
      return;
    }
    const { headers } = socket.handshake;
    const session = readCookie(headers.cookie, SESSION_COOKIE);
    if (session) {
      if (!sameOrigin(headers.origin, headers.host))
        throw new Error('Origine refusée');
      const user = await this.sessions.resolve(session);
      if (!user) throw new Error('Session expirée ou invalide');
      socket.data.user = user;
      await socket.join(`agent:${user.sub}`);
      await socket.join(`session:${sessionKey(session)}`);
      if (user.agencyId) await socket.join(`agency:${user.agencyId}`);
      return;
    }
    this.logger.warn(
      `Connexion refusée : ni session ni agence (${socket.handshake.address})`,
    );
    throw new Error('Session ou agence requise');
  }
}
