import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, eq, inArray, ne } from 'drizzle-orm';
import type { CounterStatus } from '@qms/shared';
import { InjectDb, type Db } from '../db/db.module.js';
import { counters, tickets } from '../db/schema.js';
import { QueueEvents } from './queue-events.js';
import { QueueService } from './queue.service.js';

/** Ouverture, pause et fermeture des guichets par les agents (slide 6). */
@Injectable()
export class CounterService {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly queue: QueueService,
    private readonly events: QueueEvents,
  ) {}

  async open(counterId: string, agentId: string) {
    const counter = await this.db.transaction(async (tx) => {
      const [c] = await tx
        .select()
        .from(counters)
        .where(eq(counters.id, counterId))
        .for('update');
      if (!c) throw new NotFoundException('Guichet introuvable');
      if (
        c.currentAgentId &&
        c.currentAgentId !== agentId &&
        c.status !== 'CLOSED'
      ) {
        throw new BadRequestException(
          'Ce guichet est déjà occupé par un autre agent',
        );
      }
      const elsewhere = await tx
        .select({ id: counters.id })
        .from(counters)
        .where(
          and(
            eq(counters.currentAgentId, agentId),
            ne(counters.id, counterId),
            ne(counters.status, 'CLOSED'),
          ),
        );
      if (elsewhere.length)
        throw new BadRequestException('Cet agent occupe déjà un autre guichet');

      const [row] = await tx
        .update(counters)
        .set({ status: 'OPEN', currentAgentId: agentId, updatedAt: new Date() })
        .where(eq(counters.id, counterId))
        .returning();
      return row;
    });
    this.events.emit([{ type: 'queue.changed', agencyId: counter.agencyId }]);
    await this.queue.dispatch(counter.agencyId);
    return counter;
  }

  pause(counterId: string, agentId: string) {
    return this.leave(counterId, agentId, 'PAUSED');
  }

  close(counterId: string, agentId: string) {
    return this.leave(counterId, agentId, 'CLOSED');
  }

  private async leave(
    counterId: string,
    agentId: string,
    status: Exclude<CounterStatus, 'OPEN'>,
  ) {
    const counter = await this.db.transaction(async (tx) => {
      const [c] = await tx
        .select()
        .from(counters)
        .where(eq(counters.id, counterId))
        .for('update');
      if (!c) throw new NotFoundException('Guichet introuvable');
      if (c.currentAgentId !== agentId)
        throw new ForbiddenException("Ce guichet n'est pas le vôtre");

      const inProgress = await tx
        .select({ id: tickets.id })
        .from(tickets)
        .where(
          and(
            eq(tickets.agentId, agentId),
            inArray(tickets.status, ['CALLED', 'SERVING']),
          ),
        );
      if (inProgress.length) {
        throw new BadRequestException(
          'Terminez, transférez ou mettez en attente le ticket en cours avant de quitter le guichet',
        );
      }

      await this.queue.releaseOffersOf(tx, agentId);
      const [row] = await tx
        .update(counters)
        .set({
          status,
          currentAgentId: status === 'CLOSED' ? null : agentId,
          updatedAt: new Date(),
        })
        .where(eq(counters.id, counterId))
        .returning();
      return row;
    });
    this.events.emit([{ type: 'queue.changed', agencyId: counter.agencyId }]);
    await this.queue.dispatch(counter.agencyId);
    return counter;
  }
}
