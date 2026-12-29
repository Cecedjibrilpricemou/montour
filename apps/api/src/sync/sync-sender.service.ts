import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, asc, count, eq, inArray, isNull, sql } from 'drizzle-orm';
import { InjectDb, type Db } from '../db/db.module.js';
import {
  agencies,
  counterServices,
  counters,
  organizations,
  outbox,
  rejectReasons,
  services,
  ticketEvents,
  ticketSteps,
  tickets,
  users,
} from '../db/schema.js';
import {
  SYNC_TOKEN_HEADER,
  type SyncIdentity,
  type SyncResult,
} from './sync.types.js';

const MAX_DELAY_MS = 10 * 60_000;
const REQUEST_TIMEOUT_MS = 30_000;
const DEFAULT_BATCH = 200;

export interface SyncState {
  lastAttemptAt: Date | null;
  lastSuccessAt: Date | null;
  lastError: string | null;
}

/**
 * Serveur d'agence : envoie au cloud la boîte d'envoi (outbox), par lots, dès qu'Internet répond.
 * Chaque lot porte l'état actuel des tickets concernés, leurs étapes et leur journal, plus les
 * données de référence (services, guichets, noms des agents) ; jamais le téléphone d'un client
 * ni l'adresse e-mail d'un agent. En cas d'échec, les lignes restent en attente et le délai
 * avant le prochain essai double, jusqu'à 10 minutes.
 */
@Injectable()
export class SyncSender implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(SyncSender.name);
  private timer?: NodeJS.Timeout;
  private running = false;
  private failures = 0;
  private state: SyncState = { lastAttemptAt: null, lastSuccessAt: null, lastError: null };

  constructor(
    @InjectDb() private readonly db: Db,
    private readonly config: ConfigService,
  ) {}

  get enabled(): boolean {
    return (
      this.config.get('APP_MODE') === 'agency' &&
      !!this.config.get('CLOUD_URL') &&
      !!this.config.get('SYNC_TOKEN')
    );
  }

  private get interval(): number {
    return this.config.get<number>('SYNC_INTERVAL_MS') ?? 30_000;
  }

  onApplicationBootstrap() {
    if (!this.enabled || this.config.get('NODE_ENV') === 'test') return;
    this.logger.log(`Synchronisation vers ${this.config.get('CLOUD_URL')} toutes les ${this.interval / 1000} s`);
    this.schedule(5_000);
  }

  onApplicationShutdown() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
  }

  private schedule(ms: number) {
    this.timer = setTimeout(async () => {
      const res = await this.syncOnce();
      this.failures = res.ok ? 0 : this.failures + 1;
      if (!res.ok) this.logger.warn(`Synchronisation en échec (${this.failures}) : ${res.error}`);
      else if (res.sent) this.logger.log(`${res.sent} événement(s) envoyé(s) au cloud`);
      if (this.timer) this.schedule(Math.min(this.interval * 2 ** this.failures, MAX_DELAY_MS));
    }, ms);
    this.timer.unref();
  }

  status(): SyncState & { mode: string; enabled: boolean } {
    return { mode: this.config.get('APP_MODE') ?? 'agency', enabled: this.enabled, ...this.state };
  }

  /** Lignes de la boîte d'envoi pas encore acceptées par le cloud. */
  async pendingCount(): Promise<number> {
    const [row] = await this.db.select({ n: count() }).from(outbox).where(isNull(outbox.syncedAt));
    return Number(row?.n ?? 0);
  }

  /** Pour les tests. */
  resetState() {
    this.state = { lastAttemptAt: null, lastSuccessAt: null, lastError: null };
    this.failures = 0;
  }

  /** Envoie tout ce qui est en attente, lot après lot ; s'arrête au premier échec. */
  async syncOnce(opts: { batchSize?: number } = {}): Promise<SyncResult> {
    if (!this.enabled) return { ok: false, sent: 0, error: 'Synchronisation non configurée' };
    if (this.running) return { ok: true, sent: 0 };
    this.running = true;
    this.state.lastAttemptAt = new Date();
    let sent = 0;
    let inFlight: string[] | null = null;
    try {
      const who = (await this.call('GET', '/api/sync/whoami')) as SyncIdentity;
      const size = opts.batchSize ?? DEFAULT_BATCH;
      for (;;) {
        const built = await this.buildBatch(who.agencyId, size);
        if (!built) break;
        inFlight = built.ids;
        await this.call('POST', '/api/sync/batch', built.batch);
        await this.db.update(outbox).set({ syncedAt: new Date() }).where(inArray(outbox.id, built.ids));
        inFlight = null;
        sent += built.ids.length;
        if (built.ids.length < size) break;
      }
      this.state.lastSuccessAt = new Date();
      this.state.lastError = null;
      return { ok: true, sent };
    } catch (e) {
      const error = (e as Error).message;
      this.state.lastError = error;
      await this.db
        .update(outbox)
        .set({ attempts: sql`${outbox.attempts} + 1` })
        .where(inFlight ? inArray(outbox.id, inFlight) : isNull(outbox.syncedAt))
        .catch(() => undefined);
      return { ok: false, sent, error };
    } finally {
      this.running = false;
    }
  }

  /**
   * Prochain lot de l'agence : les plus anciennes lignes en attente (identifiants UUIDv7, donc
   * dans l'ordre d'arrivée) et l'état actuel des tickets qu'elles concernent.
   */
  async buildBatch(agencyId: string, limit: number) {
    const pending = await this.db
      .select({ id: outbox.id, ticketId: tickets.id })
      .from(outbox)
      .innerJoin(tickets, eq(tickets.id, sql`${outbox.aggregateId}::uuid`))
      .where(
        and(isNull(outbox.syncedAt), eq(outbox.aggregateType, 'ticket'), eq(tickets.agencyId, agencyId)),
      )
      .orderBy(asc(outbox.id))
      .limit(limit);
    if (!pending.length) return null;
    const ticketIds = [...new Set(pending.map((p) => p.ticketId))];

    const [agency] = await this.db.select().from(agencies).where(eq(agencies.id, agencyId));
    const [organization] = await this.db
      .select({
        id: organizations.id,
        name: organizations.name,
        sector: organizations.sector,
        rules: organizations.rules,
        brandColor: organizations.brandColor,
        accentColor: organizations.accentColor,
      })
      .from(organizations)
      .where(eq(organizations.id, agency.organizationId));
    const ticketRows = (await this.db.select().from(tickets).where(inArray(tickets.id, ticketIds))).map(
      // Le téléphone ne quitte pas l'agence.
      ({ phone: _phone, ...t }) => t,
    );
    const steps = await this.db.select().from(ticketSteps).where(inArray(ticketSteps.ticketId, ticketIds));
    const events = await this.db.select().from(ticketEvents).where(inArray(ticketEvents.ticketId, ticketIds));
    const serviceRows = await this.db.select().from(services).where(eq(services.agencyId, agencyId));
    const counterRows = await this.db.select().from(counters).where(eq(counters.agencyId, agencyId));
    const links = counterRows.length
      ? await this.db
          .select()
          .from(counterServices)
          .where(inArray(counterServices.counterId, counterRows.map((c) => c.id)))
      : [];
    const reasons = await this.db
      .select()
      .from(rejectReasons)
      .where(eq(rejectReasons.organizationId, agency.organizationId));

    // Seulement les agents cités par ce lot : nom et rôles, sans e-mail ni mot de passe.
    const refs = new Set<string>();
    const add = (v: unknown) => typeof v === 'string' && refs.add(v);
    counterRows.forEach((c) => add(c.currentAgentId));
    ticketRows.forEach((t) => [t.agentId, t.offeredToUserId].forEach(add));
    steps.forEach((s) => add(s.agentId));
    events.forEach((e) => [e.actorUserId, e.payload?.agentId].forEach(add));
    const people = refs.size
      ? await this.db
          .select({ id: users.id, agencyId: users.agencyId, fullName: users.fullName, roles: users.roles })
          .from(users)
          .where(inArray(users.id, [...refs]))
      : [];

    return {
      ids: pending.map((p) => p.id),
      batch: {
        organization,
        agency: {
          id: agency.id,
          organizationId: agency.organizationId,
          code: agency.code,
          name: agency.name,
          timezone: agency.timezone,
          kioskLocked: agency.kioskLocked,
        },
        services: serviceRows,
        counters: counterRows,
        counterServices: links,
        rejectReasons: reasons,
        users: people,
        tickets: ticketRows,
        steps,
        events,
      },
    };
  }

  private async call(method: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown> {
    const base = String(this.config.get('CLOUD_URL')).replace(/\/+$/, '');
    let res: Response;
    try {
      res = await fetch(`${base}${path}`, {
        method,
        headers: {
          [SYNC_TOKEN_HEADER]: String(this.config.get('SYNC_TOKEN')),
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (e) {
      this.logger.warn(`Cloud injoignable : ${(e as Error).message}`);
      throw new Error('serveur central injoignable (connexion Internet de l’agence ou adresse du serveur central)');
    }
    const text = await res.text();
    if (!res.ok) {
      let message = text.slice(0, 300);
      try {
        const m = (JSON.parse(text) as { message?: unknown }).message;
        if (m) message = Array.isArray(m) ? m.join(', ') : String(m);
      } catch {
        /* réponse non JSON */
      }
      this.logger.warn(`Le cloud a répondu ${res.status} : ${message}`);
      // Pour l'écran de supervision : ce qui se passe et quoi faire, sans code technique.
      if (res.status === 401 || res.status === 403) {
        throw new Error('accès refusé par le serveur central : le jeton de l’agence est absent, invalide ou retiré. Demandez-en un nouveau à l’éditeur');
      }
      throw new Error('le serveur central a refusé l’envoi ; il sera retenté automatiquement');
    }
    return text ? JSON.parse(text) : null;
  }
}
