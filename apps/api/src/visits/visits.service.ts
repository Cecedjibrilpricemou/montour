import { BadGatewayException, BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, asc, desc, eq, gte, inArray, isNull, or, sql } from 'drizzle-orm';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import QRCode from 'qrcode';
import {
  formatVisitCode,
  normalizeVisitCode,
  VISIT_CODE_ALPHABET,
  VISIT_CODE_LENGTH,
  VISIT_FOLLOW_UP,
  VISIT_OPEN_FOR_ANSWER,
  visitWaitAllowed,
  type VisitStatus,
} from '@qms/shared';
import type { AuthUser } from '../auth/auth.types.js';
import { AccessService } from '../auth/access.service.js';
import { AuditService } from '../audit/audit.service.js';
import { InjectDb, type Db } from '../db/db.module.js';
import { newId } from '../db/ids.js';
import { agencies, notifications, organizations, users, visits } from '../db/schema.js';
import { Mailer, type MailMessage } from '../mail/mailer.js';
import { arrivalTiming, visitArrivalEmail, visitCancelledEmail, visitDateLabel, visitInvitationEmail } from '../mail/visit-email.js';
import { QueueEvents, type QueueEvent } from '../queue/queue-events.js';
import { serviceDayOf } from '../queue/queue.service.js';
import type { AnswerVisitDto, CreateVisitDto, WalkInDto } from './visits.dto.js';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

/** Code de la carte : 8 caractères (≈ 40 bits), sans caractères qui se confondent. */
function newCode(): string {
  let c = '';
  for (let i = 0; i < VISIT_CODE_LENGTH; i++) c += VISIT_CODE_ALPHABET[randomInt(VISIT_CODE_ALPHABET.length)];
  return c;
}

const ALREADY: Partial<Record<VisitStatus, string>> = {
  ACCEPTED: 'Vous avez déjà répondu : vous recevez ce visiteur.',
  REFUSED: 'Vous avez déjà répondu : visite refusée.',
  LEFT: 'Vous avez déjà répondu, et le visiteur est reparti.',
  CANCELLED: 'Ce rendez-vous a été annulé.',
  EXPECTED: 'Le visiteur n’est pas encore arrivé.',
};

type VisitRow = typeof visits.$inferSelect;

/**
 * Visites et rendez-vous (slides 7 et 8). L'hôte annonce son visiteur ; à l'arrivée (accueil ou
 * borne), il est prévenu par e-mail, sur la plateforme et en temps réel, et répond : recevoir,
 * patienter ou refuser. Le code et le jeton du lien de réponse ne sont gardés qu'en empreinte.
 */
@Injectable()
export class VisitsService {
  private readonly logger = new Logger(VisitsService.name);

  constructor(
    @InjectDb() private readonly db: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly mailer: Mailer,
    private readonly events: QueueEvents,
    private readonly config: ConfigService,
  ) {}

  private get sender(): string {
    return this.config.get<string>('MAIL_FROM_NAME', "MonTour — File d'attente");
  }

  // ── Lecture ──────────────────────────────────────────────────────────

  /** Visite avec le nom de l'hôte et de l'agence. */
  private async view(where: ReturnType<typeof eq> | ReturnType<typeof and> | ReturnType<typeof or>) {
    const rows = await this.db
      .select({ v: visits, hostName: users.fullName, hostEmail: users.email, hostLanguage: users.uiLanguage, agencyName: agencies.name, timezone: agencies.timezone })
      .from(visits)
      .innerJoin(users, eq(users.id, visits.hostUserId))
      .innerJoin(agencies, eq(agencies.id, visits.agencyId))
      .where(where);
    return rows;
  }

  private static dto(r: { v: VisitRow; hostName: string; agencyName: string }) {
    const { v } = r;
    return {
      id: v.id,
      kind: v.kind,
      status: v.status,
      visitorName: v.visitorName,
      visitorPhone: v.visitorPhone,
      visitorEmail: v.visitorEmail,
      purpose: v.purpose,
      scheduledAt: v.scheduledAt,
      visitDay: v.visitDay,
      agencyId: v.agencyId,
      agencyName: r.agencyName,
      hostUserId: v.hostUserId,
      hostName: r.hostName,
      arrivedAt: v.arrivedAt,
      waitUntil: v.waitUntil,
      answeredAt: v.answeredAt,
      answerComment: v.answerComment,
      escalatedAt: v.escalatedAt,
      leftAt: v.leftAt,
    };
  }

  private async one(id: string) {
    const [r] = await this.view(eq(visits.id, id));
    if (!r) throw new NotFoundException('Visite introuvable');
    return r;
  }

  async mine(user: AuthUser) {
    const today = serviceDayOf(new Date(), 'Africa/Conakry');
    const rows = await this.db
      .select({ v: visits, hostName: users.fullName, agencyName: agencies.name })
      .from(visits)
      .innerJoin(users, eq(users.id, visits.hostUserId))
      .innerJoin(agencies, eq(agencies.id, visits.agencyId))
      .where(and(eq(visits.hostUserId, user.sub), gte(visits.visitDay, today)))
      .orderBy(asc(visits.visitDay), sql`${visits.scheduledAt} asc nulls last`, asc(visits.createdAt));
    return rows.map(VisitsService.dto);
  }

  /** Accueil : visites du jour dans l'agence (attendus, arrivés, reçus…). */
  async forAgency(user: AuthUser, agencyId: string) {
    const agency = await this.access.assertAgency(user, agencyId);
    const today = serviceDayOf(new Date(), agency.timezone);
    const rows = await this.db
      .select({ v: visits, hostName: users.fullName, agencyName: agencies.name })
      .from(visits)
      .innerJoin(users, eq(users.id, visits.hostUserId))
      .innerJoin(agencies, eq(agencies.id, visits.agencyId))
      .where(and(eq(visits.agencyId, agencyId), eq(visits.visitDay, today)))
      .orderBy(sql`${visits.scheduledAt} asc nulls last`, asc(visits.createdAt));
    return rows.map(VisitsService.dto);
  }

  /** Borne : personnes de l'agence qu'un visiteur peut demander (noms seulement). */
  async hosts(agencyId: string) {
    return this.db
      .select({ id: users.id, fullName: users.fullName })
      .from(users)
      .where(and(eq(users.agencyId, agencyId), eq(users.active, true)))
      .orderBy(asc(users.fullName));
  }

  // ── Rendez-vous annoncé ──────────────────────────────────────────────

  async invite(user: AuthUser, dto: CreateVisitDto) {
    const agency = await this.access.assertAgency(user, dto.agencyId);
    if (!user.organizationId || user.organizationId !== agency.organizationId)
      throw new ForbiddenException('Seul le personnel du client peut annoncer un visiteur.');
    const when = new Date(dto.scheduledAt);
    const day = serviceDayOf(when, agency.timezone);
    if (day < serviceDayOf(new Date(), agency.timezone))
      throw new BadRequestException('La date du rendez-vous est passée : choisissez aujourd’hui ou un jour à venir.');

    const code = newCode();
    const id = newId();
    await this.db.insert(visits).values({
      id,
      organizationId: agency.organizationId,
      agencyId: agency.id,
      hostUserId: user.sub,
      kind: 'INVITED',
      status: 'EXPECTED',
      visitorName: dto.visitorName,
      visitorPhone: dto.visitorPhone,
      visitorEmail: dto.visitorEmail,
      purpose: dto.purpose,
      scheduledAt: when,
      visitDay: day,
      codeHash: sha(code),
      createdBy: user.sub,
    });
    // La carte n'existe que dans l'e-mail du visiteur : s'il ne part pas, pas de rendez-vous.
    try {
      await this.sendCard(id, code);
    } catch (e) {
      await this.db.delete(visits).where(eq(visits.id, id));
      this.logger.error(`Carte de rendez-vous non envoyée : ${e instanceof Error ? e.message : String(e)}`);
      throw new BadGatewayException(
        'L’e-mail du visiteur n’a pas pu être envoyé : vérifiez son adresse, puis réessayez. Le rendez-vous n’a pas été créé.',
      );
    }
    await this.audit.log(user, { organizationId: agency.organizationId, action: 'visit.create', entity: 'visit', entityId: id, data: { visitDay: day } });
    return { ...VisitsService.dto(await this.one(id)), cardSentTo: dto.visitorEmail };
  }

  /** Carte du visiteur : code et QR code (même contenu), envoyés par e-mail ; jamais renvoyée. */
  private async sendCard(id: string, code: string) {
    const r = await this.one(id);
    const shown = formatVisitCode(code);
    const qr = await QRCode.toBuffer(shown, { type: 'png', width: 360, margin: 2, errorCorrectionLevel: 'M' });
    const [org] = await this.db.select({ name: organizations.name }).from(organizations).where(eq(organizations.id, r.v.organizationId));
    await this.mailer.send(
      visitInvitationEmail({
        to: { email: r.v.visitorEmail!, name: r.v.visitorName },
        hostName: r.hostName,
        organizationName: org?.name ?? '',
        agencyName: r.agencyName,
        when: visitDateLabel(r.v.scheduledAt ?? new Date(), r.timezone),
        purpose: r.v.purpose,
        code: shown,
        qrPng: qr,
        sender: this.sender,
      }),
    );
  }

  async cancel(user: AuthUser, id: string) {
    const r = await this.one(id);
    if (r.v.hostUserId !== user.sub) throw new ForbiddenException('Seule la personne visitée peut annuler ce rendez-vous.');
    if (r.v.status !== 'EXPECTED') throw new ConflictException(ALREADY[r.v.status] ?? 'Ce rendez-vous ne peut plus être annulé.');
    await this.db.update(visits).set({ status: 'CANCELLED', updatedAt: new Date() }).where(eq(visits.id, id));
    if (r.v.visitorEmail) {
      const [org] = await this.db.select({ name: organizations.name }).from(organizations).where(eq(organizations.id, r.v.organizationId));
      await this.trySend(
        visitCancelledEmail({
          to: { email: r.v.visitorEmail, name: r.v.visitorName },
          hostName: r.hostName,
          organizationName: org?.name ?? '',
          when: visitDateLabel(r.v.scheduledAt ?? new Date(), r.timezone),
          sender: this.sender,
        }),
      );
    }
    await this.audit.log(user, { organizationId: r.v.organizationId, action: 'visit.cancel', entity: 'visit', entityId: id });
    this.events.emit([{ type: 'visit.updated', agencyId: r.v.agencyId, visitId: id, status: 'CANCELLED' }]);
    return VisitsService.dto({ ...r, v: { ...r.v, status: 'CANCELLED' } });
  }

  // ── Arrivée ──────────────────────────────────────────────────────────

  /** Code présenté à l'accueil ou à la borne : valable une fois, le jour prévu, dans cette agence. */
  async checkIn(agencyId: string, rawCode: string, baseUrl: string, actor: AuthUser | null = null) {
    const code = normalizeVisitCode(rawCode);
    const [r] = await this.view(eq(visits.codeHash, sha(code)));
    if (!r || r.v.organizationId !== (await this.agencyOrg(agencyId)))
      throw new NotFoundException('Code inconnu : vérifiez-le, ou adressez-vous à l’accueil.');
    if (r.v.agencyId !== agencyId) throw new BadRequestException(`Ce rendez-vous est prévu dans une autre agence : ${r.agencyName}.`);
    if (r.v.status === 'CANCELLED') throw new ConflictException('Ce rendez-vous a été annulé.');
    if (r.v.status !== 'EXPECTED') throw new ConflictException('Ce code a déjà été utilisé.');
    // La date, c'est la date ; l'heure, elle, ne bloque pas : l'hôte voit l'écart et décide.
    const today = serviceDayOf(new Date(), r.timezone);
    const planned = visitDateLabel(r.v.scheduledAt ?? new Date(), r.timezone);
    if (r.v.visitDay < today)
      throw new BadRequestException(
        `Ce rendez-vous était prévu le ${planned} : il n’est plus valable. Demandez un nouveau rendez-vous à la personne que vous venez voir.`,
      );
    if (r.v.visitDay > today) throw new BadRequestException(`Ce rendez-vous est prévu le ${planned} : présentez-vous ce jour-là.`);
    const token = randomBytes(24).toString('base64url');
    const updated = await this.db
      .update(visits)
      .set({ status: 'ARRIVED', arrivedAt: new Date(), answerTokenHash: sha(token), linkBaseUrl: baseUrl, updatedAt: new Date() })
      .where(and(eq(visits.id, r.v.id), eq(visits.status, 'EXPECTED')))
      .returning({ id: visits.id });
    if (!updated.length) throw new ConflictException('Ce code a déjà été utilisé.');
    await this.audit.log(actor, { organizationId: r.v.organizationId, action: 'visit.checkin', entity: 'visit', entityId: r.v.id, data: { via: actor ? 'accueil' : 'borne' } });
    await this.alertHost(r.v.id, token, baseUrl, false);
    return VisitsService.dto(await this.one(r.v.id));
  }

  /** Visiteur sans rendez-vous : la personne demandée est prévenue et répond de la même façon. */
  async walkIn(agencyId: string, dto: WalkInDto, baseUrl: string, actor: AuthUser | null) {
    const [agency] = await this.db.select().from(agencies).where(eq(agencies.id, agencyId));
    if (!agency) throw new NotFoundException('Agence introuvable');
    const [host] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, dto.hostUserId), eq(users.organizationId, agency.organizationId), eq(users.active, true)));
    if (!host) throw new NotFoundException('Personne introuvable dans cette agence.');
    const token = randomBytes(24).toString('base64url');
    const id = newId();
    const now = new Date();
    await this.db.insert(visits).values({
      id,
      organizationId: agency.organizationId,
      agencyId,
      hostUserId: host.id,
      kind: 'WALK_IN',
      status: 'ARRIVED',
      visitorName: dto.visitorName,
      visitorPhone: dto.visitorPhone,
      purpose: dto.purpose,
      visitDay: serviceDayOf(now, agency.timezone),
      arrivedAt: now,
      answerTokenHash: sha(token),
      linkBaseUrl: baseUrl,
      createdBy: actor?.sub ?? null,
    });
    await this.audit.log(actor, { organizationId: agency.organizationId, action: 'visit.walkin', entity: 'visit', entityId: id, data: { via: actor ? 'accueil' : 'borne' } });
    await this.alertHost(id, token, baseUrl, false);
    return VisitsService.dto(await this.one(id));
  }

  async leave(user: AuthUser, id: string) {
    const r = await this.one(id);
    await this.access.assertAgency(user, r.v.agencyId);
    if (['EXPECTED', 'CANCELLED', 'LEFT'].includes(r.v.status))
      throw new ConflictException('Ce visiteur n’est pas à l’accueil.');
    await this.db.update(visits).set({ status: 'LEFT', leftAt: new Date(), updatedAt: new Date() }).where(eq(visits.id, id));
    await this.audit.log(user, { organizationId: r.v.organizationId, action: 'visit.leave', entity: 'visit', entityId: id });
    this.events.emit([{ type: 'visit.updated', agencyId: r.v.agencyId, visitId: id, status: 'LEFT' }]);
    return VisitsService.dto(await this.one(id));
  }

  /** Alerte à l'hôte : e-mail (avec son lien de réponse), messagerie de la plateforme, temps réel. */
  async alertHost(visitId: string, token: string, baseUrl: string, reminder: boolean, reminderNote?: string) {
    const r = await this.one(visitId);
    const title = `${reminder ? 'Rappel : ' : ''}${r.v.visitorName} est à l’accueil`;
    const timing =
      r.v.kind === 'INVITED' && r.v.scheduledAt ? arrivalTiming(r.v.scheduledAt, r.v.arrivedAt ?? new Date(), r.timezone) : undefined;
    const body =
      (r.v.kind === 'INVITED' ? `Rendez-vous : ${r.v.purpose}.` : `Sans rendez-vous, motif : ${r.v.purpose}.`) +
      (timing ? ` ${timing}.` : '') +
      ' Répondez : recevoir, patienter ou refuser.';
    const fullBody = reminderNote ? `${reminderNote} ${body}` : body;
    await this.db.insert(notifications).values({ id: newId(), userId: r.v.hostUserId, visitId, kind: reminder ? 'VISIT_REMINDER' : 'VISIT_ARRIVED', title, body: fullBody });
    await this.trySend(
      visitArrivalEmail({
        to: { email: r.hostEmail, name: r.hostName },
        visitorName: r.v.visitorName,
        visitorPhone: r.v.visitorPhone,
        purpose: r.v.purpose,
        agencyName: r.agencyName,
        invited: r.v.kind === 'INVITED',
        timing,
        answerUrl: `${baseUrl}/visite/${token}`,
        reminder,
        reminderNote,
        sender: this.sender,
      }),
    );
    this.events.emit([
      { type: 'visit.alert', userId: r.v.hostUserId, visitId, title, reminder },
      { type: 'visit.updated', agencyId: r.v.agencyId, visitId, status: r.v.status },
    ]);
  }

  // ── Relance de l'hôte qui ne répond pas ─────────────────────────────

  /**
   * Passe périodique (voir `VisitFollowUpScheduler`) : rappel à l'hôte qui n'a pas répondu, puis
   * accueil prévenu (`escalatedAt`, temps réel), selon `VISIT_FOLLOW_UP`. Chaque relance n'a lieu
   * qu'une fois (mise à jour conditionnelle) ; « patienter » remet les compteurs à zéro.
   */
  async followUp(now = new Date()): Promise<{ reminded: number; escalated: number }> {
    const due = await this.db
      .select()
      .from(visits)
      .where(and(inArray(visits.status, ['ARRIVED', 'WAITING']), or(isNull(visits.reminderSentAt), isNull(visits.escalatedAt))));
    let reminded = 0;
    let escalated = 0;
    for (const v of due) {
      const status = v.status as 'ARRIVED' | 'WAITING';
      const base = status === 'WAITING' ? v.waitUntil : v.arrivedAt;
      if (!base) continue;
      const elapsed = (now.getTime() - base.getTime()) / 60_000;
      const rule = VISIT_FOLLOW_UP[status];
      if (!v.reminderSentAt && elapsed >= rule.remind && (await this.remind(v, status, now))) reminded++;
      if (!v.escalatedAt && elapsed >= rule.escalate && (await this.escalate(v, status, now))) escalated++;
    }
    return { reminded, escalated };
  }

  private async remind(v: VisitRow, status: 'ARRIVED' | 'WAITING', now: Date): Promise<boolean> {
    const token = randomBytes(24).toString('base64url');
    const updated = await this.db
      .update(visits)
      .set({ reminderSentAt: now, reminderTokenHash: sha(token) })
      .where(and(eq(visits.id, v.id), eq(visits.status, status), isNull(visits.reminderSentAt)))
      .returning({ id: visits.id });
    if (!updated.length) return false;
    const minutes = Math.max(1, Math.round((now.getTime() - (v.arrivedAt ?? now).getTime()) / 60_000));
    const note =
      status === 'WAITING'
        ? `Le délai de patience que vous avez demandé est écoulé : ${v.visitorName} attend toujours à l’accueil.`
        : `${v.visitorName} attend à l’accueil depuis ${minutes} min, sans réponse de votre part.`;
    const base = this.config.get<string>('PUBLIC_URL') ?? v.linkBaseUrl ?? '';
    await this.alertHost(v.id, token, base.replace(/\/+$/, ''), true, note);
    await this.audit.log(null, { organizationId: v.organizationId, action: 'visit.remind', entity: 'visit', entityId: v.id, data: { status } });
    return true;
  }

  private async escalate(v: VisitRow, status: 'ARRIVED' | 'WAITING', now: Date): Promise<boolean> {
    const updated = await this.db
      .update(visits)
      .set({ escalatedAt: now })
      .where(and(eq(visits.id, v.id), eq(visits.status, status), isNull(visits.escalatedAt)))
      .returning({ id: visits.id });
    if (!updated.length) return false;
    this.events.emit([{ type: 'visit.updated', agencyId: v.agencyId, visitId: v.id, status }]);
    await this.audit.log(null, { organizationId: v.organizationId, action: 'visit.escalate', entity: 'visit', entityId: v.id, data: { status } });
    return true;
  }

  // ── Réponse de l'hôte ────────────────────────────────────────────────

  async answer(user: AuthUser, id: string, dto: AnswerVisitDto) {
    const r = await this.one(id);
    if (r.v.hostUserId !== user.sub) throw new ForbiddenException('Seule la personne visitée peut répondre.');
    const v = await this.applyAnswer(r.v, dto);
    await this.audit.log(user, { organizationId: r.v.organizationId, action: 'visit.answer', entity: 'visit', entityId: id, data: { answer: dto.answer } });
    return v;
  }

  /** Page ouverte depuis l'e-mail de l'hôte. */
  async byToken(token: string) {
    const r = await this.tokenVisit(token);
    return {
      visitorName: r.v.visitorName,
      purpose: r.v.purpose,
      kind: r.v.kind,
      status: r.v.status,
      hostName: r.hostName,
      // Langue de l'interface choisie par l'hôte : la page lui parle dans cette langue.
      language: r.hostLanguage,
      agencyId: r.v.agencyId,
      agencyName: r.agencyName,
      scheduledAt: r.v.scheduledAt,
      arrivedAt: r.v.arrivedAt,
      waitUntil: r.v.waitUntil,
      answerComment: r.v.answerComment,
    };
  }

  async answerByToken(token: string, dto: AnswerVisitDto) {
    const r = await this.tokenVisit(token);
    await this.applyAnswer(r.v, dto);
    return this.byToken(token);
  }

  private async tokenVisit(token: string) {
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw new NotFoundException('Lien inconnu ou expiré.');
    const h = sha(token);
    const [r] = await this.view(or(eq(visits.answerTokenHash, h), eq(visits.reminderTokenHash, h)));
    if (!r) throw new NotFoundException('Lien inconnu ou expiré.');
    return r;
  }

  private async applyAnswer(v: VisitRow, dto: AnswerVisitDto) {
    if (!VISIT_OPEN_FOR_ANSWER.includes(v.status)) throw new ConflictException(ALREADY[v.status] ?? 'Vous avez déjà répondu.');
    const now = new Date();
    let patch: Partial<typeof visits.$inferInsert>;
    if (dto.answer === 'WAIT') {
      if (!dto.waitMinutes || !visitWaitAllowed(dto.waitMinutes))
        throw new BadRequestException('Choisissez un délai de 10, 20 ou 30 minutes.');
      // Le délai repart : rappel à sa fin s'il n'y a pas d'autre réponse (VISIT_FOLLOW_UP).
      patch = { status: 'WAITING', waitUntil: new Date(now.getTime() + dto.waitMinutes * 60_000), reminderSentAt: null, escalatedAt: null };
    } else if (dto.answer === 'REFUSE') {
      if (!dto.comment || dto.comment.length < 3)
        throw new BadRequestException('Indiquez un motif pour le visiteur : l’accueil le lui transmettra.');
      patch = { status: 'REFUSED', answerComment: dto.comment };
    } else {
      patch = { status: 'ACCEPTED', answerComment: dto.comment || null };
    }
    const [row] = await this.db
      .update(visits)
      .set({ ...patch, answeredAt: now, updatedAt: now })
      .where(and(eq(visits.id, v.id), inArray(visits.status, [...VISIT_OPEN_FOR_ANSWER])))
      .returning();
    if (!row) throw new ConflictException('Vous avez déjà répondu.');
    // L'alerte est traitée : elle passe en « lue » dans la messagerie.
    await this.db
      .update(notifications)
      .set({ readAt: now })
      .where(and(eq(notifications.visitId, v.id), isNull(notifications.readAt)));
    const events: QueueEvent[] = [{ type: 'visit.updated', agencyId: v.agencyId, visitId: v.id, status: row.status }];
    this.events.emit(events);
    return VisitsService.dto(await this.one(v.id));
  }

  // ── Messagerie ───────────────────────────────────────────────────────

  async notificationsOf(user: AuthUser) {
    return this.db
      .select({
        id: notifications.id,
        kind: notifications.kind,
        title: notifications.title,
        body: notifications.body,
        visitId: notifications.visitId,
        createdAt: notifications.createdAt,
        readAt: notifications.readAt,
      })
      .from(notifications)
      .where(eq(notifications.userId, user.sub))
      .orderBy(desc(notifications.createdAt))
      .limit(50);
  }

  async markRead(user: AuthUser, id: string) {
    const rows = await this.db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(and(eq(notifications.id, id), eq(notifications.userId, user.sub)))
      .returning({ id: notifications.id });
    if (!rows.length) throw new NotFoundException('Notification introuvable');
    return { ok: true };
  }

  // ── Outils ───────────────────────────────────────────────────────────

  private async agencyOrg(agencyId: string): Promise<string | undefined> {
    const [a] = await this.db.select({ org: agencies.organizationId }).from(agencies).where(eq(agencies.id, agencyId));
    return a?.org;
  }

  /** Un e-mail qui ne part pas ne bloque pas la visite : l'alerte reste sur la plateforme. */
  private async trySend(m: MailMessage): Promise<boolean> {
    try {
      await this.mailer.send(m);
      return true;
    } catch (e) {
      this.logger.error(`E-mail « ${m.subject} » non envoyé à ${m.to.email} : ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  }
}
