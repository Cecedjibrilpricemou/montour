import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiTags,
} from '@nestjs/swagger';
import { and, asc, eq, inArray, max } from 'drizzle-orm';
import { ConfigService } from '@nestjs/config';
import { kioskLockForced } from '../devices/kiosk-lock.js';
import { AccessService } from '../auth/access.service.js';
import { CurrentUser, Roles } from '../auth/decorators.js';
import type { AuthUser } from '../auth/auth.types.js';
import { AuditService } from '../audit/audit.service.js';
import { InjectDb, type Db } from '../db/db.module.js';
import { newId } from '../db/ids.js';
import {
  agencies,
  counterServices,
  counters,
  organizations,
  rejectReasons,
  services,
  ticketSteps,
  tickets,
} from '../db/schema.js';
import {
  CounterServicesDto,
  CreateRejectReasonDto,
  CreateServiceDto,
  UpdateAgencyDto,
  UpdateServiceDto,
} from './admin.dto.js';
import { CounterDto } from '../queue/queue.dto.js';

class RejectReasonDto {
  @ApiProperty({ format: 'uuid' }) id: string;
  @ApiProperty() label: string;
}

class ServiceAdminDto {
  @ApiProperty({ format: 'uuid' }) id: string;
  @ApiProperty({ format: 'uuid' }) agencyId: string;
  @ApiProperty({ example: 'C' }) prefix: string;
  @ApiProperty({ example: { fr: 'Caisse' } }) name: Record<string, string>;
  @ApiProperty({ example: 'cash' }) icon: string;
  @ApiProperty({ example: '#1f6feb' }) color: string;
  @ApiProperty() avgServiceMinutes: number;
  @ApiProperty({ nullable: true, type: Number }) dailyQuota: number | null;
  @ApiProperty() active: boolean;
  @ApiProperty() sortOrder: number;
}

class AgencyListItemDto {
  @ApiProperty({ format: 'uuid' }) id: string;
  @ApiProperty({ format: 'uuid' }) organizationId: string;
  @ApiProperty() organizationName: string;
  @ApiProperty({ example: 'BANK', description: 'Code du secteur du client' }) sector: string;
  @ApiProperty() code: string;
  @ApiProperty() name: string;
  @ApiProperty({ description: 'Verrouillage effectif : celui de l’agence, ou imposé par le serveur' })
  kioskLocked: boolean;
  @ApiProperty({ description: 'Imposé par le serveur (plateforme sur Internet) : ne peut pas être levé' })
  kioskLockForced: boolean;
  @ApiProperty({ enum: ['NONE', 'NAME', 'NAME_PHOTO'] }) counterAgentDisplay: string;
}

class CounterWithServicesDto extends CounterDto {
  @ApiProperty({ type: [String], format: 'uuid' }) serviceIds: string[];
}

/** Paramétrage des services, guichets et motifs de rejet (slide 6). */
@ApiTags('Administration')
@ApiCookieAuth()
@Controller()
export class SettingsController {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly config: ConfigService,
  ) {}

  /** Verrouillage effectif d'une agence, tel que le voient l'administration et les bornes. */
  private withLock<T extends { kioskLocked: boolean }>(row: T): T & { kioskLockForced: boolean } {
    const forced = kioskLockForced(this.config);
    return { ...row, kioskLocked: row.kioskLocked || forced, kioskLockForced: forced };
  }

  // ── Lecture pour le personnel de l'agence ──

  @Get('agencies')
  @ApiOperation({
    summary: 'Agences accessibles',
    description:
      'Personnel d’agence : la sienne. Administrateur du client : celles du client. Super-administrateur : toutes.',
  })
  @ApiOkResponse({ type: [AgencyListItemDto] })
  async agencies(@CurrentUser() u: AuthUser) {
    const superAdmin = u.roles.includes('SUPER_ADMIN');
    const scope = superAdmin
      ? undefined
      : u.agencyId
        ? eq(agencies.id, u.agencyId)
        : u.organizationId
          ? eq(agencies.organizationId, u.organizationId)
          : null;
    if (scope === null) return [];
    const rows = await this.db
      .select({
        id: agencies.id,
        organizationId: agencies.organizationId,
        organizationName: organizations.name,
        sector: organizations.sector,
        code: agencies.code,
        name: agencies.name,
        kioskLocked: agencies.kioskLocked,
        counterAgentDisplay: agencies.counterAgentDisplay,
      })
      .from(agencies)
      .innerJoin(organizations, eq(organizations.id, agencies.organizationId))
      .where(scope)
      .orderBy(asc(organizations.name), asc(agencies.name));
    return rows.map((r) => this.withLock(r));
  }

  @Get('agencies/:agencyId/reject-reasons')
  @Roles('AGENT', 'RECEPTION', 'SUPERVISOR', 'ADMIN')
  @ApiOperation({ summary: 'Motifs de rejet proposés à l’agent' })
  @ApiOkResponse({ type: [RejectReasonDto] })
  async reasons(
    @Param('agencyId', ParseUUIDPipe) agencyId: string,
    @CurrentUser() u: AuthUser,
  ) {
    const agency = await this.access.assertAgency(u, agencyId);
    return this.db
      .select({ id: rejectReasons.id, label: rejectReasons.label })
      .from(rejectReasons)
      .where(
        and(
          eq(rejectReasons.organizationId, agency.organizationId),
          eq(rejectReasons.active, true),
        ),
      )
      .orderBy(asc(rejectReasons.label));
  }

  @Get('agencies/:agencyId/services')
  @Roles('AGENT', 'RECEPTION', 'SUPERVISOR', 'ADMIN', 'AUDITOR')
  @ApiOperation({
    summary: 'Services de l’agence, actifs ou non (poste agent, administration)',
    description:
      'Contrairement à la configuration de la borne, cette route sert le personnel connecté et reste accessible quand la borne est verrouillée.',
  })
  @ApiOkResponse({ type: [ServiceAdminDto] })
  async services(
    @Param('agencyId', ParseUUIDPipe) agencyId: string,
    @CurrentUser() u: AuthUser,
  ) {
    await this.access.assertAgency(u, agencyId);
    return this.db
      .select()
      .from(services)
      .where(eq(services.agencyId, agencyId))
      .orderBy(asc(services.sortOrder), asc(services.prefix));
  }

  @Get('agencies/:agencyId/counters')
  @Roles('AGENT', 'RECEPTION', 'SUPERVISOR', 'ADMIN', 'AUDITOR')
  @ApiOperation({ summary: 'Guichets de l’agence et services traités' })
  @ApiOkResponse({ type: [CounterWithServicesDto] })
  async counters(
    @Param('agencyId', ParseUUIDPipe) agencyId: string,
    @CurrentUser() u: AuthUser,
  ) {
    await this.access.assertAgency(u, agencyId);
    const list = await this.db
      .select()
      .from(counters)
      .where(eq(counters.agencyId, agencyId))
      .orderBy(asc(counters.label));
    const links = list.length
      ? await this.db
          .select()
          .from(counterServices)
          .where(
            inArray(
              counterServices.counterId,
              list.map((c) => c.id),
            ),
          )
      : [];
    return list.map((c) => ({
      ...c,
      serviceIds: links
        .filter((l) => l.counterId === c.id)
        .map((l) => l.serviceId),
    }));
  }

  // ── Gestion par l'administrateur ──

  @Patch('agencies/:agencyId')
  @Roles('ADMIN')
  @ApiOperation({
    summary: 'Modifier une agence (nom, borne verrouillée, agent sur l’écran de guichet)',
    description: 'Avec KIOSK_LOCK_FORCED=true (plateforme sur Internet), lever le verrouillage est refusé (400).',
  })
  async updateAgency(
    @Param('agencyId', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAgencyDto,
    @CurrentUser() u: AuthUser,
  ) {
    const agency = await this.access.manageAgency(u, id);
    if (dto.kioskLocked === false && kioskLockForced(this.config)) {
      throw new BadRequestException(
        'Plateforme hébergée sur Internet : les bornes et écrans restent réservés aux équipements appairés',
      );
    }
    const [row] = await this.db
      .update(agencies)
      .set(dto)
      .where(eq(agencies.id, id))
      .returning();
    await this.audit.log(u, {
      organizationId: agency.organizationId,
      action: 'agency.update',
      entity: 'agency',
      entityId: id,
      data: { ...dto },
    });
    return this.withLock(row!);
  }

  @Post('agencies/:agencyId/services')
  @Roles('ADMIN')
  @ApiOperation({
    summary: 'Ajouter un service à une agence',
    description:
      'Le client ajoute ses propres services (ex. « Western Union »). Lettre des tickets libre dans l’agence ' +
      '(omise : prise dans le nom) ; guichets facultatifs. Lettre déjà prise → 409.',
  })
  @ApiCreatedResponse({ type: ServiceAdminDto })
  async createService(
    @Param('agencyId', ParseUUIDPipe) agencyId: string,
    @Body() dto: CreateServiceDto,
    @CurrentUser() u: AuthUser,
  ) {
    const agency = await this.access.manageAgency(u, agencyId);
    const fr = typeof dto.name?.fr === 'string' ? dto.name.fr.trim() : '';
    if (fr.length < 2 || fr.length > 60)
      throw new BadRequestException('Indiquez le nom du service (2 à 60 caractères).');
    const name: Record<string, string> = { fr };
    for (const [lang, v] of Object.entries(dto.name))
      if (lang !== 'fr' && typeof v === 'string' && v.trim()) name[lang] = v.trim().slice(0, 60);

    const existing = await this.db
      .select({ prefix: services.prefix, name: services.name })
      .from(services)
      .where(eq(services.agencyId, agencyId));
    const taken = new Map(existing.map((e) => [e.prefix, e.name.fr]));
    let prefix = dto.prefix;
    if (prefix && taken.has(prefix)) {
      throw new ConflictException(
        `La lettre ${prefix} est déjà utilisée par « ${taken.get(prefix)} » dans cette agence : choisissez-en une autre.`,
      );
    }
    if (!prefix) {
      const fromName = fr
        .normalize('NFD')
        .replace(/[^A-Za-z]/g, '')
        .toUpperCase()
        .split('');
      const all = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
      prefix = [...fromName, ...all].find((l) => !taken.has(l));
      if (!prefix)
        throw new ConflictException('Toutes les lettres de A à Z sont déjà utilisées dans cette agence.');
    }

    const counterIds = dto.counterIds ?? [];
    if (counterIds.length) {
      const valid = await this.db
        .select({ id: counters.id })
        .from(counters)
        .where(and(inArray(counters.id, counterIds), eq(counters.agencyId, agencyId)));
      if (valid.length !== counterIds.length)
        throw new BadRequestException('Un des guichets choisis n’appartient pas à cette agence.');
    }

    const [{ last }] = await this.db
      .select({ last: max(services.sortOrder) })
      .from(services)
      .where(eq(services.agencyId, agencyId));
    const id = newId();
    const row = await this.db.transaction(async (tx) => {
      const [created] = await tx
        .insert(services)
        .values({
          id,
          agencyId,
          prefix: prefix!,
          name: name as { fr: string },
          icon: dto.icon,
          color: dto.color,
          avgServiceMinutes: dto.avgServiceMinutes,
          dailyQuota: dto.dailyQuota ?? null,
          sortOrder: (last ?? -1) + 1,
        })
        .returning();
      if (counterIds.length)
        await tx.insert(counterServices).values(counterIds.map((counterId) => ({ counterId, serviceId: id })));
      return created!;
    });
    await this.audit.log(u, {
      organizationId: agency.organizationId,
      action: 'service.create',
      entity: 'service',
      entityId: id,
      data: { prefix: row.prefix, name: fr, counters: counterIds.length },
    });
    return row;
  }

  @Delete('services/:serviceId')
  @Roles('ADMIN')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Retirer un service jamais utilisé',
    description: 'Un service qui a déjà eu des tickets se désactive (PATCH active=false) : 409.',
  })
  async removeService(@Param('serviceId', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    const { service, organizationId } = await this.access.manageService(u, id);
    const [used] = await this.db.select({ id: tickets.id }).from(tickets).where(eq(tickets.serviceId, id)).limit(1);
    const [step] = used
      ? [used]
      : await this.db.select({ id: ticketSteps.id }).from(ticketSteps).where(eq(ticketSteps.serviceId, id)).limit(1);
    if (step) {
      throw new ConflictException(
        `« ${service.name.fr} » a déjà servi : son historique doit rester dans les rapports. Pour ne plus le proposer, désactivez-le.`,
      );
    }
    await this.db.transaction(async (tx) => {
      await tx.delete(counterServices).where(eq(counterServices.serviceId, id));
      await tx.delete(services).where(eq(services.id, id));
    });
    await this.audit.log(u, {
      organizationId,
      action: 'service.remove',
      entity: 'service',
      entityId: id,
      data: { prefix: service.prefix, name: service.name.fr },
    });
  }

  @Patch('services/:serviceId')
  @Roles('ADMIN')
  @ApiOperation({
    summary: 'Modifier un service (libellés, durée, quota, activation)',
  })
  async updateService(
    @Param('serviceId', ParseUUIDPipe) id: string,
    @Body() dto: UpdateServiceDto,
    @CurrentUser() u: AuthUser,
  ) {
    const { organizationId } = await this.access.manageService(u, id);
    if (dto.name && !(typeof dto.name.fr === 'string' && dto.name.fr.trim())) {
      throw new BadRequestException('Le libellé français est obligatoire');
    }
    const [row] = await this.db
      .update(services)
      .set({ ...dto, name: dto.name as { fr: string } | undefined })
      .where(eq(services.id, id))
      .returning();
    await this.audit.log(u, {
      organizationId,
      action: 'service.update',
      entity: 'service',
      entityId: id,
      data: { ...dto },
    });
    return row;
  }

  @Put('counters/:counterId/services')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Définir les services traités par un guichet' })
  @ApiOkResponse({ type: CounterWithServicesDto })
  async setCounterServices(
    @Param('counterId', ParseUUIDPipe) id: string,
    @Body() dto: CounterServicesDto,
    @CurrentUser() u: AuthUser,
  ) {
    const { counter, organizationId } = await this.access.manageCounter(u, id);
    if (dto.serviceIds.length) {
      const valid = await this.db
        .select({ id: services.id })
        .from(services)
        .where(
          and(
            inArray(services.id, dto.serviceIds),
            eq(services.agencyId, counter.agencyId),
          ),
        );
      if (valid.length !== dto.serviceIds.length)
        throw new BadRequestException(
          'Un des services n’appartient pas à cette agence',
        );
    }
    await this.db.transaction(async (tx) => {
      await tx.delete(counterServices).where(eq(counterServices.counterId, id));
      if (dto.serviceIds.length)
        await tx
          .insert(counterServices)
          .values(
            dto.serviceIds.map((serviceId) => ({ counterId: id, serviceId })),
          );
      await this.audit.log(
        u,
        {
          organizationId,
          action: 'counter.services',
          entity: 'counter',
          entityId: id,
          data: { ...dto },
        },
        tx,
      );
    });
    return { ...counter, serviceIds: dto.serviceIds };
  }

  @Post('organizations/:organizationId/reject-reasons')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Ajouter un motif de rejet' })
  @ApiCreatedResponse({ type: RejectReasonDto })
  async addReason(
    @Param('organizationId', ParseUUIDPipe) orgId: string,
    @Body() dto: CreateRejectReasonDto,
    @CurrentUser() u: AuthUser,
  ) {
    this.access.assertOrganization(u, orgId);
    const [row] = await this.db
      .insert(rejectReasons)
      .values({ id: newId(), organizationId: orgId, label: dto.label.trim() })
      .returning();
    await this.audit.log(u, {
      organizationId: orgId,
      action: 'reject-reason.create',
      entity: 'reject-reason',
      entityId: row.id,
      data: { label: row.label },
    });
    return { id: row.id, label: row.label };
  }
}
