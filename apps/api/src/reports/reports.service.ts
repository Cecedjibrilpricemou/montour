import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { InjectDb, type Db } from '../db/db.module.js';
import { agencies } from '../db/schema.js';
import { serviceDayOf } from '../queue/queue.service.js';

export interface ServiceStats {
  serviceDay?: string;
  serviceId: string;
  prefix: string;
  name: string;
  /** Nom anglais, s'il existe (tableau de bord seulement). */
  nameEn?: string;
  /** Couleur de ligne du service (tableau de bord seulement). */
  color?: string;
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
  /** Propositions laissées sans réponse 30 s (slide 18). */
  ignored: number;
  noShow: number;
  avgServiceMinutes: number;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 366;

type Row = Record<string, unknown>;
const num = (v: unknown) => (v == null ? 0 : Number(v));

/** Statistiques et rapports, calculés à partir des étapes et du journal des tickets. */
@Injectable()
export class ReportsService {
  constructor(@InjectDb() private readonly db: Db) {}

  /** Période validée ; par défaut la journée en cours dans le fuseau de l'agence. */
  async period(agencyId: string, from?: string, to?: string) {
    const agency = await this.agency(agencyId);
    const today = serviceDayOf(new Date(), agency.timezone);
    const f = from || today;
    const t = to || from || today;
    for (const d of [f, t]) {
      if (!DATE.test(d) || Number.isNaN(Date.parse(`${d}T00:00:00Z`))) {
        throw new BadRequestException(
          `Date invalide : ${d} (format attendu AAAA-MM-JJ)`,
        );
      }
    }
    const days =
      (Date.parse(`${t}T00:00:00Z`) - Date.parse(`${f}T00:00:00Z`)) /
      86_400_000;
    if (days < 0)
      throw new BadRequestException('La date de fin précède la date de début');
    if (days >= MAX_DAYS)
      throw new BadRequestException(`Période limitée à ${MAX_DAYS} jours`);
    return { agency, from: f, to: t };
  }

  /** Tableau de bord en direct de la journée (slide 6). */
  async dashboard(agencyId: string) {
    const { agency, from: day } = await this.period(agencyId);

    const live = await this.rows(sql`
      select s.id as service_id,
        count(t.id) filter (where t.status in ('WAITING','OFFERED')) as waiting,
        count(t.id) filter (where t.status in ('CALLED','SERVING')) as in_service
      from services s left join tickets t on t.service_id = s.id and t.agency_id = s.agency_id
      where s.agency_id = ${agencyId}
      group by s.id`);
    const liveById = new Map(live.map((r) => [String(r.service_id), r]));

    const perService = await this.serviceStats(agencyId, day, day, false);
    const services: ServiceStats[] = (
      await this.rows(
        sql`select id, prefix, color, name->>'fr' as name, name->>'en' as name_en from services where agency_id = ${agencyId} and active order by sort_order`,
      )
    ).map((s) => {
      const stats = perService.find((p) => p.serviceId === s.id);
      return {
        serviceId: String(s.id),
        prefix: String(s.prefix),
        name: String(s.name),
        ...(s.name_en ? { nameEn: String(s.name_en) } : {}),
        color: String(s.color),
        waiting: num(liveById.get(String(s.id))?.waiting),
        issued: stats?.issued ?? 0,
        served: stats?.served ?? 0,
        noShow: stats?.noShow ?? 0,
        cancelled: stats?.cancelled ?? 0,
        transferred: stats?.transferred ?? 0,
        avgWaitMinutes: stats?.avgWaitMinutes ?? 0,
        avgServiceMinutes: stats?.avgServiceMinutes ?? 0,
      };
    });

    const [totals] = await this.rows(sql`
      select
        count(*) filter (where st.outcome = 'DONE') as served,
        count(*) filter (where st.outcome = 'NO_SHOW') as no_show,
        count(*) filter (where st.outcome = 'CANCELLED') as cancelled,
        round(avg(extract(epoch from st.called_at - st.entered_at) / 60)::numeric, 1) as avg_wait,
        round((avg(extract(epoch from st.closed_at - st.serving_at) / 60) filter (where st.outcome = 'DONE'))::numeric, 1) as avg_service
      from ticket_steps st join tickets t on t.id = st.ticket_id
      where t.agency_id = ${agencyId} and t.service_day = ${day}`);

    const [ctr] = await this.rows(sql`
      select count(*) filter (where status = 'OPEN') as open,
             count(*) filter (where status = 'PAUSED') as paused,
             count(*) filter (where status = 'CLOSED') as closed
      from counters where agency_id = ${agencyId}`);

    return {
      agencyId,
      agencyName: agency.name,
      serviceDay: day,
      generatedAt: new Date().toISOString(),
      waiting: services.reduce((a, s) => a + (s.waiting ?? 0), 0),
      inService: live.reduce((a, r) => a + num(r.in_service), 0),
      served: num(totals?.served),
      noShow: num(totals?.no_show),
      cancelled: num(totals?.cancelled),
      avgWaitMinutes: num(totals?.avg_wait),
      avgServiceMinutes: num(totals?.avg_service),
      counters: {
        open: num(ctr?.open),
        paused: num(ctr?.paused),
        closed: num(ctr?.closed),
      },
      services,
      agents: await this.agentStats(agencyId, day, day),
    };
  }

  /** Rapport d'activité sur une période : par jour et service, et par agent. */
  async report(agencyId: string, from?: string, to?: string) {
    const p = await this.period(agencyId, from, to);
    return {
      agencyId,
      agencyName: p.agency.name,
      period: { from: p.from, to: p.to },
      generatedAt: new Date().toISOString(),
      services: await this.serviceStats(agencyId, p.from, p.to, true),
      agents: await this.agentStats(agencyId, p.from, p.to),
    };
  }

  private async serviceStats(
    agencyId: string,
    from: string,
    to: string,
    byDay: boolean,
  ): Promise<ServiceStats[]> {
    const rows = await this.rows(sql`
      select ${byDay ? sql`t.service_day::text` : sql`null`} as service_day,
        s.id as service_id, s.prefix, s.name->>'fr' as name, s.sort_order,
        count(*) as issued,
        count(*) filter (where st.outcome = 'DONE') as served,
        count(*) filter (where st.outcome = 'NO_SHOW') as no_show,
        count(*) filter (where st.outcome = 'CANCELLED') as cancelled,
        count(*) filter (where st.outcome = 'TRANSFERRED') as transferred,
        round(avg(extract(epoch from st.called_at - st.entered_at) / 60)::numeric, 1) as avg_wait,
        round((avg(extract(epoch from st.closed_at - st.serving_at) / 60) filter (where st.outcome = 'DONE'))::numeric, 1) as avg_service
      from ticket_steps st
        join tickets t on t.id = st.ticket_id
        join services s on s.id = st.service_id
      where t.agency_id = ${agencyId} and t.service_day between ${from} and ${to}
      group by 1, s.id
      order by 1 nulls first, s.sort_order`);
    return rows.map((r) => ({
      ...(byDay ? { serviceDay: String(r.service_day) } : {}),
      serviceId: String(r.service_id),
      prefix: String(r.prefix),
      name: String(r.name),
      issued: num(r.issued),
      served: num(r.served),
      noShow: num(r.no_show),
      cancelled: num(r.cancelled),
      transferred: num(r.transferred),
      avgWaitMinutes: num(r.avg_wait),
      avgServiceMinutes: num(r.avg_service),
    }));
  }

  private async agentStats(
    agencyId: string,
    from: string,
    to: string,
  ): Promise<AgentStats[]> {
    const rows = await this.rows(sql`
      with scope as (
        select id from tickets where agency_id = ${agencyId} and service_day between ${from} and ${to}
      ),
      steps as (
        select st.agent_id,
          count(*) filter (where st.outcome = 'DONE') as served,
          count(*) filter (where st.outcome = 'NO_SHOW') as no_show,
          avg(extract(epoch from st.closed_at - st.serving_at) / 60) filter (where st.outcome = 'DONE') as avg_service
        from ticket_steps st join scope on scope.id = st.ticket_id
        where st.agent_id is not null
        group by st.agent_id
      ),
      rejected as (
        select e.actor_user_id as agent_id, count(*) as n
        from ticket_events e join scope on scope.id = e.ticket_id
        where e.type = 'REJECT' and e.actor_user_id is not null
        group by e.actor_user_id
      ),
      ignored as (
        select (e.payload->>'agentId')::uuid as agent_id, count(*) as n
        from ticket_events e join scope on scope.id = e.ticket_id
        where e.type = 'EXPIRE_OFFER' and e.payload->>'reason' = 'TIMEOUT' and e.payload->>'agentId' is not null
        group by 1
      ),
      ids as (select agent_id from steps union select agent_id from rejected union select agent_id from ignored)
      select u.id as agent_id, u.full_name,
        coalesce(s.served, 0) as served, coalesce(r.n, 0) as rejected, coalesce(i.n, 0) as ignored,
        coalesce(s.no_show, 0) as no_show, round(s.avg_service::numeric, 1) as avg_service
      from ids
        join users u on u.id = ids.agent_id
        left join steps s on s.agent_id = ids.agent_id
        left join rejected r on r.agent_id = ids.agent_id
        left join ignored i on i.agent_id = ids.agent_id
      order by u.full_name`);
    return rows.map((r) => ({
      agentId: String(r.agent_id),
      fullName: String(r.full_name),
      served: num(r.served),
      rejected: num(r.rejected),
      ignored: num(r.ignored),
      noShow: num(r.no_show),
      avgServiceMinutes: num(r.avg_service),
    }));
  }

  private async agency(agencyId: string) {
    const [a] = await this.db
      .select()
      .from(agencies)
      .where(eq(agencies.id, agencyId));
    if (!a) throw new NotFoundException('Agence introuvable');
    return a;
  }

  private async rows(q: ReturnType<typeof sql>): Promise<Row[]> {
    const res = await this.db.execute(q);
    return res.rows as Row[];
  }
}
