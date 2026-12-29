import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  lt,
  or,
  sql,
} from 'drizzle-orm';
import {
  InvalidTransitionError,
  UI_LANGUAGES,
  TicketAction,
  estimateWaitMinutes,
  type I18nText,
  type Language,
  nextStatus,
  sortQueue,
  type SectorRules,
} from '@qms/shared';
import { InjectDb, type Db, type DbOrTx } from '../db/db.module.js';
import { newId } from '../db/ids.js';
import {
  agencies,
  counterServices,
  counters,
  dailySequences,
  organizations,
  outbox,
  services,
  ticketEvents,
  ticketSteps,
  tickets,
  userPhotos,
  users,
} from '../db/schema.js';
import { QueueEvents, type QueueEvent } from './queue-events.js';
import type {
  RejectInput,
  TakeTicketInput,
  TakeTicketResult,
  TicketRow,
} from './queue.types.js';

type Tx = DbOrTx;

interface EventMeta {
  actorUserId?: string | null;
  counterId?: string | null;
  reasonId?: string | null;
  comment?: string | null;
  payload?: Record<string, unknown>;
}

/** Jour de service dans le fuseau de l'agence (AAAA-MM-JJ) : la numérotation repart à 1 chaque jour. */
export function serviceDayOf(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export const formatNumber = (prefix: string, seq: number) =>
  `${prefix}-${String(seq).padStart(3, '0')}`;

/**
 * Cœur de la file d'attente (slide 3).
 * Règle : chaque changement est écrit en base dans une transaction ; les événements temps réel
 * ne partent qu'après validation. Un redémarrage ne perd donc aucun ticket.
 */
@Injectable()
export class QueueService {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly events: QueueEvents,
  ) {}

  // ───────────────────────────── Prise de ticket ─────────────────────────────

  async takeTicket(input: TakeTicketInput): Promise<TakeTicketResult> {
    const out: QueueEvent[] = [];
    const ticket = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .select({ service: services, timezone: agencies.timezone })
        .from(services)
        .innerJoin(agencies, eq(agencies.id, services.agencyId))
        .where(
          and(
            eq(services.id, input.serviceId),
            eq(services.agencyId, input.agencyId),
            eq(services.active, true),
          ),
        );
      if (!row)
        throw new BadRequestException(
          "Ce service n'existe pas dans cette agence",
        );
      const { service, timezone } = row;

      const now = new Date();
      const serviceDay = serviceDayOf(now, timezone);

      // Numérotation sous verrou de ligne : la transaction annulée (quota…) ne consomme aucun numéro.
      const [{ seq }] = await tx
        .insert(dailySequences)
        .values({
          agencyId: input.agencyId,
          serviceDay,
          prefix: service.prefix,
          lastValue: 1,
        })
        .onConflictDoUpdate({
          target: [
            dailySequences.agencyId,
            dailySequences.serviceDay,
            dailySequences.prefix,
          ],
          set: { lastValue: sql`${dailySequences.lastValue} + 1` },
        })
        .returning({ seq: dailySequences.lastValue });

      if (service.dailyQuota != null && seq > service.dailyQuota) {
        throw new ConflictException(
          `Quota quotidien atteint pour ce service (${service.dailyQuota} tickets)`,
        );
      }

      const [t] = await tx
        .insert(tickets)
        .values({
          id: newId(),
          agencyId: input.agencyId,
          number: formatNumber(service.prefix, seq),
          prefix: service.prefix,
          seq,
          serviceDay,
          serviceId: service.id,
          priority: input.priority ?? 'NORMAL',
          channel: input.channel ?? 'KIOSK',
          language: input.language ?? 'fr',
          phone: input.phone ?? null,
          createdAt: now,
        })
        .returning();

      await tx.insert(ticketSteps).values({
        id: newId(),
        ticketId: t.id,
        serviceId: service.id,
        stepOrder: 1,
        enteredAt: now,
      });
      await this.record(tx, t, 'CREATE', null, {});
      out.push(
        { type: 'ticket.updated', agencyId: t.agencyId, ticket: t },
        { type: 'queue.changed', agencyId: t.agencyId },
      );
      return t;
    });
    this.events.emit(out);

    await this.dispatch(input.agencyId);
    return this.withPosition(ticket.id);
  }

  /** Personnes devant et attente estimée, recalculées à partir de l'état réel de la file. */
  async withPosition(ticketId: string): Promise<TakeTicketResult> {
    const ticket = await this.getTicket(ticketId);
    const service = (
      await this.db
        .select()
        .from(services)
        .where(eq(services.id, ticket.serviceId))
    )[0];
    const rules = await this.rulesOf(this.db, ticket.agencyId);

    const inService = await this.db
      .select({
        id: tickets.id,
        status: tickets.status,
        priority: tickets.priority,
        createdAt: tickets.createdAt,
      })
      .from(tickets)
      .where(
        and(
          eq(tickets.serviceId, ticket.serviceId),
          inArray(tickets.status, ['WAITING', 'OFFERED']),
        ),
      );

    let peopleAhead = 0;
    if (ticket.status === 'WAITING') {
      const offered = inService.filter((t) => t.status === 'OFFERED').length;
      const waiting = sortQueue(
        inService.filter((t) => t.status === 'WAITING'),
        new Date(),
        rules.priorityBonus,
      );
      peopleAhead = offered + waiting.findIndex((t) => t.id === ticket.id);
    }

    const [{ open }] = await this.db
      .select({ open: count() })
      .from(counters)
      .innerJoin(counterServices, eq(counterServices.counterId, counters.id))
      .where(
        and(
          eq(counterServices.serviceId, ticket.serviceId),
          eq(counters.status, 'OPEN'),
        ),
      );

    return {
      ticket,
      peopleAhead,
      estimatedWaitMinutes: estimateWaitMinutes(
        peopleAhead,
        service.avgServiceMinutes,
        Number(open),
      ),
    };
  }

  // ─────────────────────────── Proposition aux agents ───────────────────────────

  /**
   * Propose les tickets en attente aux agents libres des guichets ouverts.
   * Un verrou consultatif par agence évite que deux propositions simultanées choisissent le même ticket.
   * Appelée après chaque ticket pris ou clôturé : elle doit rester légère quand personne n'est libre
   * (cas courant aux heures d'affluence), et ne lit la file qu'une fois sinon.
   */
  dispatch(agencyId: string): Promise<TicketRow[]> {
    // Demandes regroupées par agence : une répartition en cours, au plus une autre en attente.
    // Celle en attente démarre après la fin de la première, donc voit tous les changements déjà
    // validés par les demandeurs ; sous affluence, N demandes simultanées coûtent deux passages
    // au lieu de N passages en file derrière le verrou.
    let state = this.dispatching.get(agencyId);
    if (!state) {
      state = { running: null, queued: null };
      this.dispatching.set(agencyId, state);
    }
    const s = state;
    if (!s.running) {
      s.running = this.runDispatch(agencyId).finally(() => {
        s.running = null;
        if (!s.queued) this.dispatching.delete(agencyId);
      });
      return s.running;
    }
    s.queued ??= s.running
      .catch(() => undefined)
      .then(() => {
        s.queued = null;
        this.dispatching.set(agencyId, s);
        return this.dispatch(agencyId);
      });
    return s.queued;
  }

  private readonly dispatching = new Map<
    string,
    {
      running: Promise<TicketRow[]> | null;
      queued: Promise<TicketRow[]> | null;
    }
  >();

  private async runDispatch(agencyId: string): Promise<TicketRow[]> {
    // Sortie rapide, sans verrou : aucun agent libre à un guichet ouvert, donc rien à proposer.
    if (!(await this.hasFreeAgent(agencyId))) return [];

    const out: QueueEvent[] = [];
    const offered = await this.db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${agencyId}))`,
      );
      const rules = await this.rulesOf(tx, agencyId);
      const now = new Date();

      const openCounters = await tx
        .select()
        .from(counters)
        .where(
          and(
            eq(counters.agencyId, agencyId),
            eq(counters.status, 'OPEN'),
            isNotNull(counters.currentAgentId),
          ),
        )
        .orderBy(asc(counters.updatedAt));

      const busy = await tx
        .select({ offeredTo: tickets.offeredToUserId, agent: tickets.agentId })
        .from(tickets)
        .where(
          and(
            eq(tickets.agencyId, agencyId),
            inArray(tickets.status, ['OFFERED', 'CALLED', 'SERVING']),
          ),
        );
      const busyAgents = new Set(
        busy.flatMap((b) => [b.offeredTo, b.agent]).filter(Boolean) as string[],
      );
      const free = openCounters.filter(
        (c) => !busyAgents.has(c.currentAgentId!),
      );
      if (!free.length) return [];

      // Services de chaque guichet libre, en une requête.
      const links = await tx
        .select({
          counterId: counterServices.counterId,
          serviceId: counterServices.serviceId,
        })
        .from(counterServices)
        .where(
          inArray(
            counterServices.counterId,
            free.map((c) => c.id),
          ),
        );
      const servicesOf = new Map<string, Set<string>>();
      for (const l of links) {
        if (!servicesOf.has(l.counterId))
          servicesOf.set(l.counterId, new Set());
        servicesOf.get(l.counterId)!.add(l.serviceId);
      }
      const wanted = [...new Set(links.map((l) => l.serviceId))];
      if (!wanted.length) return [];

      // La file, lue et triée une seule fois ; chaque guichet prend le premier ticket qu'il peut traiter.
      const queue = sortQueue(
        await tx
          .select()
          .from(tickets)
          .where(
            and(
              eq(tickets.agencyId, agencyId),
              eq(tickets.status, 'WAITING'),
              inArray(tickets.serviceId, wanted),
            ),
          ),
        now,
        rules.priorityBonus,
      );
      const taken = new Set<string>();

      // Second passage, rare : tickets que l'agent a laissé passer (30 s sans réponse) mais n'a pas
      // rejetés ni transférés. Sans autre agent pour les prendre, ils lui reviennent au lieu d'attendre sans fin.
      const rejectedBy = async (agentId: string, ids: string[]) => {
        if (!ids.length) return new Set<string>();
        const rows = await tx
          .select({ ticketId: ticketEvents.ticketId })
          .from(ticketEvents)
          .where(
            and(
              inArray(ticketEvents.ticketId, ids),
              inArray(ticketEvents.type, ['REJECT', 'TRANSFER']),
              eq(ticketEvents.actorUserId, agentId),
            ),
          );
        return new Set(rows.map((r) => r.ticketId));
      };

      const result: TicketRow[] = [];
      for (const pass of ['first', 'ignored'] as const) {
        for (const counter of free) {
          const agentId = counter.currentAgentId!;
          if (busyAgents.has(agentId)) continue;
          const svc = servicesOf.get(counter.id);
          if (!svc) continue;
          let next: TicketRow | undefined;
          if (pass === 'first') {
            next = queue.find(
              (t) =>
                !taken.has(t.id) &&
                svc.has(t.serviceId) &&
                !(t.declinedBy ?? []).includes(agentId),
            );
          } else {
            const ignored = queue.filter(
              (t) =>
                !taken.has(t.id) &&
                svc.has(t.serviceId) &&
                (t.declinedBy ?? []).includes(agentId),
            );
            const rejected = await rejectedBy(
              agentId,
              ignored.map((t) => t.id),
            );
            next = ignored.find((t) => !rejected.has(t.id));
          }
          if (!next) continue;
          taken.add(next.id);

          const row = await this.transition(
            tx,
            next,
            TicketAction.OFFER,
            {
              offeredToUserId: agentId,
              counterId: counter.id,
              offerExpiresAt: new Date(
                now.getTime() + rules.offerTimeoutSeconds * 1000,
              ),
            },
            { counterId: counter.id, payload: { agentId } },
          );
          busyAgents.add(agentId);
          result.push(row);
          out.push(
            { type: 'ticket.offered', agencyId, ticket: row, agentId },
            { type: 'ticket.updated', agencyId, ticket: row },
          );
        }
      }
      if (result.length) out.push({ type: 'queue.changed', agencyId });
      return result;
    });
    this.events.emit(out);
    return offered;
  }

  /** Un agent est-il libre (guichet ouvert, ni ticket proposé ni client en cours) ? */
  private async hasFreeAgent(agencyId: string): Promise<boolean> {
    const rows = await this.db.execute(sql`
      select 1 from ${counters} c
      where c.agency_id = ${agencyId} and c.status = 'OPEN' and c.current_agent_id is not null
        and not exists (
          select 1 from ${tickets} t
          where t.agency_id = ${agencyId}
            and ((t.status = 'OFFERED' and t.offered_to_user_id = c.current_agent_id)
              or (t.status in ('CALLED', 'SERVING') and t.agent_id = c.current_agent_id))
        )
      limit 1`);
    return rows.rows.length > 0;
  }

  /** Propositions restées sans réponse (30 s) : rendues à la file et proposées à un autre agent. */
  async expireOffers(now: Date = new Date()): Promise<number> {
    const expired = await this.db
      .select()
      .from(tickets)
      .where(
        and(eq(tickets.status, 'OFFERED'), lt(tickets.offerExpiresAt, now)),
      );

    const agenciesTouched = new Set<string>();
    let released = 0;
    for (const t of expired) {
      await this.mutate(t.id, async (tx, cur) => {
        // Accepté ou rejeté entre-temps : rien à faire.
        if (
          cur.status !== 'OFFERED' ||
          !cur.offerExpiresAt ||
          cur.offerExpiresAt >= now
        )
          return cur;
        agenciesTouched.add(cur.agencyId);
        released++;
        return this.releaseOffer(tx, cur, true, 'TIMEOUT');
      });
    }
    for (const agencyId of agenciesTouched) await this.dispatch(agencyId);
    return released;
  }

  // ───────────────────────────── Décision de l'agent ─────────────────────────────

  async accept(ticketId: string, agentId: string): Promise<TicketRow> {
    const row = await this.mutate(ticketId, async (tx, t) => {
      this.assertOfferedTo(t, agentId);
      const now = new Date();
      const called = await this.transition(
        tx,
        t,
        TicketAction.ACCEPT,
        {
          agentId,
          callCount: 1,
          calledAt: now,
          offeredToUserId: null,
          offerExpiresAt: null,
        },
        { actorUserId: agentId, counterId: t.counterId },
      );
      await this.updateCurrentStep(tx, t.id, {
        calledAt: now,
        agentId,
        counterId: t.counterId,
      });
      return called;
    });
    await this.emitCalled(row);
    return row;
  }

  async reject(
    ticketId: string,
    agentId: string,
    input: RejectInput,
  ): Promise<TicketRow> {
    const comment = input.comment?.trim();
    if (!comment)
      throw new BadRequestException(
        'Un commentaire est obligatoire pour rejeter un ticket',
      );
    const outcome = input.outcome ?? 'REQUEUE';
    if (outcome === 'TRANSFER' && !input.targetServiceId) {
      throw new BadRequestException(
        'Indiquez le service vers lequel transférer le ticket',
      );
    }

    const row = await this.mutate(ticketId, async (tx, t) => {
      this.assertOfferedTo(t, agentId);
      let cur = await this.transition(
        tx,
        t,
        TicketAction.REJECT,
        {
          offeredToUserId: null,
          offerExpiresAt: null,
          counterId: null,
          declinedBy: sql`array_append(${tickets.declinedBy}, ${agentId}::uuid)`,
        },
        {
          actorUserId: agentId,
          counterId: t.counterId,
          reasonId: input.reasonId ?? null,
          comment,
          payload: { outcome },
        },
      );
      if (outcome === 'TRANSFER')
        cur = await this.doTransfer(tx, cur, agentId, input.targetServiceId!, [
          agentId,
        ]);
      if (outcome === 'CANCEL')
        cur = await this.doCancel(tx, cur, agentId, comment);
      return cur;
    });
    await this.dispatch(row.agencyId);
    return this.getTicket(row.id);
  }

  // ───────────────────────────── Appel, service, clôture ─────────────────────────────

  async recall(ticketId: string, agentId: string): Promise<TicketRow> {
    const row = await this.mutate(ticketId, async (tx, t) => {
      this.assertAgentOwns(t, agentId);
      const rules = await this.rulesOf(tx, t.agencyId);
      if (t.callCount >= rules.maxCalls) {
        throw new BadRequestException(
          `Déjà ${rules.maxCalls} appels : déclarez le client absent ou mettez le ticket en attente`,
        );
      }
      return this.transition(
        tx,
        t,
        TicketAction.RECALL,
        { callCount: t.callCount + 1, calledAt: new Date() },
        {
          actorUserId: agentId,
          counterId: t.counterId,
          payload: { callCount: t.callCount + 1 },
        },
      );
    });
    await this.emitCalled(row);
    return row;
  }

  async start(ticketId: string, agentId: string): Promise<TicketRow> {
    return this.mutate(ticketId, async (tx, t) => {
      this.assertAgentOwns(t, agentId);
      const now = new Date();
      const row = await this.transition(
        tx,
        t,
        TicketAction.START,
        { servingAt: now },
        { actorUserId: agentId, counterId: t.counterId },
      );
      await this.updateCurrentStep(tx, t.id, { servingAt: now });
      return row;
    });
  }

  async close(ticketId: string, agentId: string): Promise<TicketRow> {
    const row = await this.mutate(ticketId, async (tx, t) => {
      this.assertAgentOwns(t, agentId);
      const now = new Date();
      const done = await this.transition(
        tx,
        t,
        TicketAction.CLOSE,
        { closedAt: now },
        { actorUserId: agentId, counterId: t.counterId },
      );
      await this.updateCurrentStep(tx, t.id, {
        closedAt: now,
        outcome: 'DONE',
      });
      return done;
    });
    await this.dispatch(row.agencyId);
    return row;
  }

  async noShow(ticketId: string, agentId: string): Promise<TicketRow> {
    const row = await this.mutate(ticketId, async (tx, t) => {
      this.assertAgentOwns(t, agentId);
      const now = new Date();
      const r = await this.transition(
        tx,
        t,
        TicketAction.NO_SHOW,
        { closedAt: now },
        { actorUserId: agentId, counterId: t.counterId },
      );
      await this.updateCurrentStep(tx, t.id, {
        closedAt: now,
        outcome: 'NO_SHOW',
      });
      return r;
    });
    await this.dispatch(row.agencyId);
    return row;
  }

  /** Mise de côté (absent, opération en attente de validation…). */
  async hold(
    ticketId: string,
    actorId: string,
    comment?: string,
  ): Promise<TicketRow> {
    const row = await this.mutate(ticketId, async (tx, t) => {
      if (t.status !== 'WAITING') this.assertAgentOwns(t, actorId);
      return this.transition(
        tx,
        t,
        TicketAction.HOLD,
        { offeredToUserId: null, offerExpiresAt: null },
        {
          actorUserId: actorId,
          counterId: t.counterId,
          comment: comment ?? null,
        },
      );
    });
    await this.dispatch(row.agencyId);
    return row;
  }

  /** Remise en file d'un ticket mis de côté. */
  async requeue(ticketId: string, actorId: string): Promise<TicketRow> {
    const row = await this.mutate(ticketId, (tx, t) =>
      this.transition(
        tx,
        t,
        TicketAction.REQUEUE,
        { agentId: null, counterId: null, callCount: 0, calledAt: null },
        { actorUserId: actorId },
      ),
    );
    await this.dispatch(row.agencyId);
    return this.getTicket(row.id);
  }

  async transfer(
    ticketId: string,
    actorId: string,
    targetServiceId: string,
  ): Promise<TicketRow> {
    const row = await this.mutate(ticketId, async (tx, t) => {
      if (t.status === 'WAITING')
        return this.doTransfer(tx, t, actorId, targetServiceId, []);
      // L'agent qui oriente le client vers un collègue ne se voit pas reproposer le ticket.
      this.assertAgentOwns(t, actorId);
      return this.doTransfer(tx, t, actorId, targetServiceId, [actorId]);
    });
    await this.dispatch(row.agencyId);
    return this.getTicket(row.id);
  }

  async cancel(
    ticketId: string,
    actorId: string,
    comment: string,
  ): Promise<TicketRow> {
    if (!comment?.trim())
      throw new BadRequestException(
        'Un commentaire est obligatoire pour annuler un ticket',
      );
    const row = await this.mutate(ticketId, (tx, t) =>
      this.doCancel(tx, t, actorId, comment.trim()),
    );
    await this.dispatch(row.agencyId);
    return row;
  }

  /** Rend à la file les tickets proposés à un agent (fermeture ou pause du guichet). */
  async releaseOffersOf(tx: Tx, agentId: string): Promise<TicketRow[]> {
    const offered = await tx
      .select()
      .from(tickets)
      .where(
        and(
          eq(tickets.status, 'OFFERED'),
          eq(tickets.offeredToUserId, agentId),
        ),
      )
      .for('update');
    const res: TicketRow[] = [];
    for (const t of offered)
      res.push(await this.releaseOffer(tx, t, false, 'COUNTER_CLOSED'));
    return res;
  }

  // ───────────────────────────── Lecture ─────────────────────────────

  async getTicket(id: string): Promise<TicketRow> {
    const [t] = await this.db.select().from(tickets).where(eq(tickets.id, id));
    if (!t) throw new NotFoundException('Ticket introuvable');
    return t;
  }

  /** File d'une agence dans l'ordre de passage. */
  async getQueue(agencyId: string, serviceId?: string): Promise<TicketRow[]> {
    const rules = await this.rulesOf(this.db, agencyId);
    const rows = await this.db
      .select()
      .from(tickets)
      .where(
        and(
          eq(tickets.agencyId, agencyId),
          inArray(tickets.status, [
            'WAITING',
            'OFFERED',
            'CALLED',
            'SERVING',
            'ON_HOLD',
          ]),
          serviceId ? eq(tickets.serviceId, serviceId) : undefined,
        ),
      );
    const active = rows.filter((t) => t.status !== 'WAITING');
    return [
      ...active,
      ...sortQueue(
        rows.filter((t) => t.status === 'WAITING'),
        new Date(),
        rules.priorityBonus,
      ),
    ];
  }

  /** Configuration de la borne : services actifs, priorités du secteur, langues. */
  /** Couleurs du client de l'agence (borne, écrans) ; nulles : celles de la plateforme. */
  async agencyBrand(
    agencyId: string,
  ): Promise<{ color: string | null; accent: string | null }> {
    const [row] = await this.db
      .select({
        color: organizations.brandColor,
        accent: organizations.accentColor,
      })
      .from(agencies)
      .innerJoin(organizations, eq(organizations.id, agencies.organizationId))
      .where(eq(agencies.id, agencyId));
    if (!row) throw new NotFoundException('Agence introuvable');
    return row.color ? row : { color: null, accent: null };
  }

  async kioskConfig(agencyId: string) {
    const [agency] = await this.db
      .select()
      .from(agencies)
      .where(eq(agencies.id, agencyId));
    if (!agency) throw new NotFoundException('Agence introuvable');
    const rules = await this.rulesOf(this.db, agencyId);
    const list = await this.db
      .select()
      .from(services)
      .where(and(eq(services.agencyId, agencyId), eq(services.active, true)))
      .orderBy(asc(services.sortOrder));
    const ids = list.map((s) => s.id);
    const waiting = new Map<string, number>();
    const open = new Map<string, number>();
    if (ids.length) {
      const w = await this.db
        .select({ serviceId: tickets.serviceId, n: count() })
        .from(tickets)
        .where(and(inArray(tickets.serviceId, ids), inArray(tickets.status, ['WAITING', 'OFFERED'])))
        .groupBy(tickets.serviceId);
      for (const r of w) waiting.set(r.serviceId, Number(r.n));
      const o = await this.db
        .select({ serviceId: counterServices.serviceId, n: count() })
        .from(counters)
        .innerJoin(counterServices, eq(counterServices.counterId, counters.id))
        .where(and(inArray(counterServices.serviceId, ids), eq(counters.status, 'OPEN')))
        .groupBy(counterServices.serviceId);
      for (const r of o) open.set(r.serviceId, Number(r.n));
    }
    return {
      agencyId,
      agencyName: agency.name,
      services: list.map((s) => {
        const people = waiting.get(s.id) ?? 0;
        return {
          id: s.id,
          prefix: s.prefix,
          name: s.name,
          icon: s.icon,
          color: s.color,
          // Pour les tuiles de la borne : l'attente qu'aurait un ticket pris maintenant.
          waiting: people,
          estimatedWaitMinutes: estimateWaitMinutes(people, s.avgServiceMinutes, open.get(s.id) ?? 0),
        };
      }),
      priorities: rules.priorities,
      languages: [...UI_LANGUAGES],
    };
  }

  /**
   * Grand écran : derniers appels (numéro, guichet, service, langue du ticket ; jamais de nom),
   * nom de l'agence et personnes en attente par service pour le bandeau.
   */
  async recentCalls(agencyId: string, limit = 5) {
    const rows = await this.db
      .select({
        ticketId: tickets.id,
        number: tickets.number,
        counterLabel: counters.label,
        serviceName: services.name,
        serviceColor: services.color,
        language: tickets.language,
        calledAt: ticketEvents.at,
      })
      .from(ticketEvents)
      .innerJoin(tickets, eq(tickets.id, ticketEvents.ticketId))
      .innerJoin(counters, eq(counters.id, ticketEvents.counterId))
      .innerJoin(services, eq(services.id, tickets.serviceId))
      .where(
        and(
          eq(tickets.agencyId, agencyId),
          inArray(ticketEvents.type, ['ACCEPT', 'RECALL']),
        ),
      )
      .orderBy(desc(ticketEvents.id))
      .limit(limit);
    const recent = rows.map((r) => ({ ...r, serviceName: localName(r.serviceName, r.language) }));
    const [agency] = await this.db.select({ name: agencies.name }).from(agencies).where(eq(agencies.id, agencyId));
    if (!agency) throw new NotFoundException('Agence introuvable');
    const list = await this.db
      .select({ id: services.id, prefix: services.prefix, color: services.color })
      .from(services)
      .where(and(eq(services.agencyId, agencyId), eq(services.active, true)))
      .orderBy(asc(services.sortOrder));
    const counts = list.length
      ? await this.db
          .select({ serviceId: tickets.serviceId, n: count() })
          .from(tickets)
          .where(
            and(
              inArray(tickets.serviceId, list.map((s) => s.id)),
              inArray(tickets.status, ['WAITING', 'OFFERED']),
            ),
          )
          .groupBy(tickets.serviceId)
      : [];
    const waiting = list.map((s) => ({
      prefix: s.prefix,
      color: s.color,
      count: Number(counts.find((c) => c.serviceId === s.id)?.n ?? 0),
    }));
    return { current: recent[0] ?? null, recent, agencyName: agency.name, waiting };
  }

  /** Écran de guichet : libellé, ouvert ou fermé, numéro appelé ou en cours, agent présent (slide 6). */
  async counterDisplay(agencyId: string, counterId: string) {
    const [row] = await this.db
      .select({ counter: counters, mode: agencies.counterAgentDisplay })
      .from(counters)
      .innerJoin(agencies, eq(agencies.id, counters.agencyId))
      .where(and(eq(counters.id, counterId), eq(counters.agencyId, agencyId)));
    if (!row) throw new NotFoundException('Guichet introuvable');
    const { counter, mode } = row;
    const [cur] = await this.db
      .select({
        ticketId: tickets.id,
        number: tickets.number,
        serviceName: services.name,
        language: tickets.language,
        calledAt: tickets.calledAt,
        callCount: tickets.callCount,
      })
      .from(tickets)
      .innerJoin(services, eq(services.id, tickets.serviceId))
      .where(
        and(
          eq(tickets.counterId, counterId),
          inArray(tickets.status, ['CALLED', 'SERVING']),
        ),
      )
      .orderBy(desc(tickets.calledAt))
      .limit(1);
    return {
      label: counter.label,
      status: counter.status,
      current: cur
        ? {
            ...cur,
            counterLabel: counter.label,
            serviceName: localName(cur.serviceName, cur.language),
          }
        : null,
      agent: await this.counterAgent(agencyId, counter, mode),
    };
  }

  /** Agent présent au guichet, selon le réglage de l'agence ; null si rien à montrer. */
  private async counterAgent(
    agencyId: string,
    counter: typeof counters.$inferSelect,
    mode: 'NONE' | 'NAME' | 'NAME_PHOTO',
  ): Promise<{ name: string; photoUrl: string | null } | null> {
    if (
      mode === 'NONE' ||
      counter.status === 'CLOSED' ||
      !counter.currentAgentId
    )
      return null;
    const [a] = await this.db
      .select({ fullName: users.fullName, photoAt: userPhotos.updatedAt })
      .from(users)
      .leftJoin(userPhotos, eq(userPhotos.userId, users.id))
      .where(eq(users.id, counter.currentAgentId));
    if (!a) return null;
    const photoUrl =
      mode === 'NAME_PHOTO' && a.photoAt
        ? `/api/agencies/${agencyId}/counters/${counter.id}/agent-photo?v=${a.photoAt.getTime()}`
        : null;
    return { name: shortName(a.fullName), photoUrl };
  }

  /** Photo de l'agent présent au guichet (mode « nom et photo » seulement). */
  async counterAgentPhoto(
    agencyId: string,
    counterId: string,
  ): Promise<{ mime: string; data: Buffer }> {
    const [row] = await this.db
      .select({ mime: userPhotos.mime, data: userPhotos.data })
      .from(counters)
      .innerJoin(agencies, eq(agencies.id, counters.agencyId))
      .innerJoin(userPhotos, eq(userPhotos.userId, counters.currentAgentId))
      .where(
        and(
          eq(counters.id, counterId),
          eq(counters.agencyId, agencyId),
          eq(agencies.counterAgentDisplay, 'NAME_PHOTO'),
          inArray(counters.status, ['OPEN', 'PAUSED']),
        ),
      );
    if (!row) throw new NotFoundException('Aucune photo à afficher');
    return row;
  }

  /** Ticket proposé à l'agent ou en cours à son guichet. */
  async currentForAgent(agentId: string): Promise<TicketRow | null> {
    const [t] = await this.db
      .select()
      .from(tickets)
      .where(
        or(
          and(
            eq(tickets.status, 'OFFERED'),
            eq(tickets.offeredToUserId, agentId),
          ),
          and(
            eq(tickets.agentId, agentId),
            inArray(tickets.status, ['CALLED', 'SERVING']),
          ),
        ),
      )
      .limit(1);
    return t ?? null;
  }

  /**
   * Poste agent : personnes en attente dans les services de son guichet (et depuis quand),
   * trois prochains dans l'ordre de passage, clients servis aujourd'hui et durée moyenne.
   */
  async agentDesk(agentId: string) {
    const [me] = await this.db
      .select({ agencyId: users.agencyId, timezone: agencies.timezone })
      .from(users)
      .leftJoin(agencies, eq(agencies.id, users.agencyId))
      .where(eq(users.id, agentId));
    const empty = { queue: [], next: [], servedToday: 0, averageMinutes: null as number | null };
    if (!me?.agencyId) return empty;

    const day = serviceDayOf(new Date(), me.timezone ?? 'Africa/Conakry');
    const [served] = await this.db
      .select({
        n: count(),
        avg: sql<string | null>`round(avg(extract(epoch from ${ticketSteps.closedAt} - ${ticketSteps.servingAt}) / 60)::numeric, 1)`,
      })
      .from(ticketSteps)
      .innerJoin(tickets, eq(tickets.id, ticketSteps.ticketId))
      .where(
        and(
          eq(ticketSteps.agentId, agentId),
          eq(ticketSteps.outcome, 'DONE'),
          eq(tickets.agencyId, me.agencyId),
          eq(tickets.serviceDay, day),
        ),
      );
    const servedToday = Number(served?.n ?? 0);
    const averageMinutes = servedToday && served?.avg != null ? Number(served.avg) : null;

    const [counter] = await this.db
      .select({ id: counters.id })
      .from(counters)
      .where(and(eq(counters.currentAgentId, agentId), inArray(counters.status, ['OPEN', 'PAUSED'])));
    if (!counter) return { ...empty, servedToday, averageMinutes };

    const list = await this.db
      .select({ id: services.id, prefix: services.prefix, color: services.color })
      .from(services)
      .innerJoin(counterServices, eq(counterServices.serviceId, services.id))
      .where(and(eq(counterServices.counterId, counter.id), eq(services.active, true)))
      .orderBy(asc(services.sortOrder));
    const ids = list.map((s) => s.id);
    // Le ticket proposé à l'agent est déjà sur son poste : il ne compte plus dans sa file.
    const rows = ids.length
      ? await this.db
          .select()
          .from(tickets)
          .where(
            and(
              inArray(tickets.serviceId, ids),
              or(
                eq(tickets.status, 'WAITING'),
                and(eq(tickets.status, 'OFFERED'), sql`${tickets.offeredToUserId} is distinct from ${agentId}`),
              ),
            ),
          )
      : [];
    const rules = await this.rulesOf(this.db, me.agencyId);
    const queue = list.map((s) => {
      const mine = rows.filter((t) => t.serviceId === s.id);
      const oldest = mine.reduce<Date | null>((o, t) => (!o || t.createdAt < o ? t.createdAt : o), null);
      return { serviceId: s.id, prefix: s.prefix, color: s.color, waiting: mine.length, oldestAt: oldest?.toISOString() ?? null };
    });
    const next = sortQueue(rows.filter((t) => t.status === 'WAITING'), new Date(), rules.priorityBonus)
      .slice(0, 3)
      .map((t) => ({ number: t.number, serviceId: t.serviceId, priority: t.priority, createdAt: t.createdAt.toISOString() }));
    return { queue, next, servedToday, averageMinutes };
  }

  /** Reçu imprimé et renvoyé à la borne. */
  async toReceipt(r: TakeTicketResult) {
    const [s] = await this.db
      .select()
      .from(services)
      .where(eq(services.id, r.ticket.serviceId));
    return {
      id: r.ticket.id,
      number: r.ticket.number,
      serviceId: r.ticket.serviceId,
      // Dans la langue choisie à la borne, en français si le service n'est pas traduit.
      serviceName: localName(s.name, r.ticket.language),
      priority: r.ticket.priority,
      peopleAhead: r.peopleAhead,
      estimatedWaitMinutes: r.estimatedWaitMinutes,
      createdAt: r.ticket.createdAt,
    };
  }

  listSteps(ticketId: string) {
    return this.db
      .select()
      .from(ticketSteps)
      .where(eq(ticketSteps.ticketId, ticketId))
      .orderBy(asc(ticketSteps.stepOrder));
  }

  listEvents(ticketId: string) {
    return this.db
      .select()
      .from(ticketEvents)
      .where(eq(ticketEvents.ticketId, ticketId))
      .orderBy(asc(ticketEvents.id));
  }

  // ───────────────────────────── Interne ─────────────────────────────

  /** Verrouille le ticket, applique `fn` dans une transaction, puis publie la mise à jour. */
  private async mutate(
    ticketId: string,
    fn: (tx: Tx, t: TicketRow) => Promise<TicketRow>,
  ): Promise<TicketRow> {
    const row = await this.db.transaction(async (tx) => {
      const [t] = await tx
        .select()
        .from(tickets)
        .where(eq(tickets.id, ticketId))
        .for('update');
      if (!t) throw new NotFoundException('Ticket introuvable');
      return fn(tx, t);
    });
    this.events.emit([
      { type: 'ticket.updated', agencyId: row.agencyId, ticket: row },
      { type: 'queue.changed', agencyId: row.agencyId },
    ]);
    return row;
  }

  /** Applique une action de la machine à états, journalise et prépare la synchronisation cloud. */
  private async transition(
    tx: Tx,
    t: TicketRow,
    action: TicketAction,
    patch: Partial<Record<keyof TicketRow, unknown>>,
    meta: EventMeta,
  ): Promise<TicketRow> {
    let to;
    try {
      to = nextStatus(t.status, action);
    } catch (e) {
      if (e instanceof InvalidTransitionError)
        throw new ConflictException(e.message);
      throw e;
    }
    const [row] = await tx
      .update(tickets)
      .set({ ...(patch as object), status: to, updatedAt: new Date() })
      .where(and(eq(tickets.id, t.id), eq(tickets.status, t.status)))
      .returning();
    if (!row)
      throw new ConflictException(
        'Le ticket a été modifié entre-temps, réessayez',
      );
    await this.record(tx, row, action, t.status, meta);
    return row;
  }

  private async record(
    tx: Tx,
    t: TicketRow,
    type: string,
    fromStatus: TicketRow['status'] | null,
    meta: EventMeta,
  ) {
    await tx.insert(ticketEvents).values({
      id: newId(),
      ticketId: t.id,
      type,
      fromStatus,
      toStatus: t.status,
      actorUserId: meta.actorUserId ?? null,
      counterId: meta.counterId ?? null,
      reasonId: meta.reasonId ?? null,
      comment: meta.comment ?? null,
      payload: meta.payload ?? null,
    });
    // Le téléphone ne quitte pas l'agence via la synchronisation.
    const { phone: _phone, ...snapshot } = t;
    await tx.insert(outbox).values({
      id: newId(),
      aggregateType: 'ticket',
      aggregateId: t.id,
      eventType: type,
      payload: snapshot as unknown as Record<string, unknown>,
    });
  }

  private async releaseOffer(
    tx: Tx,
    t: TicketRow,
    decline: boolean,
    reason: string,
  ): Promise<TicketRow> {
    const agentId = t.offeredToUserId;
    return this.transition(
      tx,
      t,
      TicketAction.EXPIRE_OFFER,
      {
        offeredToUserId: null,
        offerExpiresAt: null,
        counterId: null,
        ...(decline && agentId
          ? {
              declinedBy: sql`array_append(${tickets.declinedBy}, ${agentId}::uuid)`,
            }
          : {}),
      },
      { counterId: t.counterId, payload: { agentId, reason } },
    );
  }

  private async doTransfer(
    tx: Tx,
    t: TicketRow,
    actorId: string,
    targetServiceId: string,
    declinedBy: string[],
  ) {
    const [target] = await tx
      .select()
      .from(services)
      .where(
        and(
          eq(services.id, targetServiceId),
          eq(services.agencyId, t.agencyId),
          eq(services.active, true),
        ),
      );
    if (!target)
      throw new BadRequestException(
        "Le service de destination n'existe pas dans cette agence",
      );

    const now = new Date();
    const steps = await tx
      .select()
      .from(ticketSteps)
      .where(eq(ticketSteps.ticketId, t.id))
      .orderBy(asc(ticketSteps.stepOrder));
    const current = steps.at(-1)!;
    await tx
      .update(ticketSteps)
      .set({ closedAt: now, outcome: 'TRANSFERRED' })
      .where(eq(ticketSteps.id, current.id));
    await tx.insert(ticketSteps).values({
      id: newId(),
      ticketId: t.id,
      serviceId: target.id,
      stepOrder: current.stepOrder + 1,
      enteredAt: now,
    });

    return this.transition(
      tx,
      t,
      TicketAction.TRANSFER,
      {
        serviceId: target.id,
        agentId: null,
        counterId: null,
        offeredToUserId: null,
        offerExpiresAt: null,
        callCount: 0,
        calledAt: null,
        servingAt: null,
        declinedBy,
      },
      {
        actorUserId: actorId,
        counterId: t.counterId,
        payload: { fromServiceId: t.serviceId, toServiceId: target.id },
      },
    );
  }

  private async doCancel(
    tx: Tx,
    t: TicketRow,
    actorId: string,
    comment: string,
  ) {
    const now = new Date();
    const row = await this.transition(
      tx,
      t,
      TicketAction.CANCEL,
      { closedAt: now, offeredToUserId: null, offerExpiresAt: null },
      { actorUserId: actorId, counterId: t.counterId, comment },
    );
    await this.updateCurrentStep(tx, t.id, {
      closedAt: now,
      outcome: 'CANCELLED',
    });
    return row;
  }

  private async updateCurrentStep(
    tx: Tx,
    ticketId: string,
    patch: Partial<typeof ticketSteps.$inferInsert>,
  ) {
    await tx.execute(sql`
      update ${ticketSteps} set ${sql.join(
        Object.entries(patch).map(
          ([k, v]) => sql`${sql.identifier(toSnake(k))} = ${v}`,
        ),
        sql`, `,
      )}
      where id = (select id from ${ticketSteps} where ticket_id = ${ticketId} order by step_order desc limit 1)`);
  }

  private async rulesOf(tx: Tx, agencyId: string): Promise<SectorRules> {
    const [r] = await tx
      .select({ rules: organizations.rules })
      .from(agencies)
      .innerJoin(organizations, eq(organizations.id, agencies.organizationId))
      .where(eq(agencies.id, agencyId));
    if (!r) throw new NotFoundException('Agence introuvable');
    return r.rules;
  }

  private assertOfferedTo(t: TicketRow, agentId: string) {
    if (t.status !== 'OFFERED' || t.offeredToUserId !== agentId) {
      throw new ForbiddenException('Ce ticket ne vous est pas proposé');
    }
  }

  private assertAgentOwns(t: TicketRow, agentId: string) {
    if (t.agentId !== agentId)
      throw new ForbiddenException(
        "Ce ticket n'est pas traité à votre guichet",
      );
  }

  private async emitCalled(t: TicketRow) {
    const [info] = await this.db
      .select({ counterLabel: counters.label, serviceName: services.name, serviceColor: services.color })
      .from(tickets)
      .innerJoin(services, eq(services.id, tickets.serviceId))
      .leftJoin(counters, eq(counters.id, tickets.counterId))
      .where(eq(tickets.id, t.id));
    this.events.emit([
      {
        type: 'ticket.called',
        agencyId: t.agencyId,
        ticket: t,
        counterLabel: info?.counterLabel ?? '',
        serviceName: info ? localName(info.serviceName, t.language) : '',
        serviceColor: info?.serviceColor ?? '',
      },
    ]);
  }
}

/** Libellé dans la langue du ticket, en français si le client ne l'a pas traduit. */
function localName(name: I18nText, language: Language): string {
  return (language !== 'fr' && name[language]) || name.fr;
}

function toSnake(s: string): string {
  return s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
}

/** « Mariama Sow Diallo » → « Mariama D. » : reconnaissable au guichet, sans nom complet affiché. */
export function shortName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length < 2) return parts[0] ?? '';
  return `${parts[0]} ${parts.at(-1)![0].toUpperCase()}.`;
}
