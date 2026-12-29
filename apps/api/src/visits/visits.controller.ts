import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiCreatedResponse, ApiHeader, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { Role } from '@qms/shared';
import { CurrentUser, Public, Roles } from '../auth/decorators.js';
import type { AuthUser } from '../auth/auth.types.js';
import { DEVICE_TOKEN_HEADER, KioskAccessGuard } from '../devices/kiosk-access.guard.js';
import { AccessService } from '../auth/access.service.js';
import { VisitsService } from './visits.service.js';
import {
  AnswerVisitDto,
  CheckInDto,
  CreateVisitDto,
  HostDto,
  InvitedVisitDto,
  KioskVisitDto,
  NotificationDto,
  VisitAnswerPageDto,
  VisitDto,
  WalkInDto,
} from './visits.dto.js';

/** Personnel qui tient l'accueil des visiteurs. */
const FRONT_DESK: Role[] = ['RECEPTION', 'SUPERVISOR', 'ADMIN', 'MANAGER'];

/** Adresse publique de la plateforme, pour les liens des e-mails. */
export function publicBase(config: ConfigService, req: Request): string {
  const base = config.get<string>('PUBLIC_URL') ?? req.headers.origin ?? `${req.protocol}://${req.get('host')}`;
  return String(base).replace(/\/+$/, '');
}

@ApiTags('Visites')
@Controller()
export class VisitsController {
  constructor(
    private readonly visits: VisitsService,
    private readonly access: AccessService,
    private readonly config: ConfigService,
  ) {}

  @Post('visits')
  @ApiOperation({
    summary: 'Annoncer un visiteur (rendez-vous)',
    description:
      'Tout membre du personnel du client. L’e-mail du visiteur est obligatoire : sa carte (code et QR code joint) ' +
      'lui est envoyée et n’est montrée nulle part ailleurs. E-mail non envoyé → 502, rendez-vous non créé. ' +
      'Pas de seconde carte : carte perdue ou jour manqué, nouveau rendez-vous.',
  })
  @ApiCreatedResponse({ type: InvitedVisitDto })
  invite(@Body() dto: CreateVisitDto, @CurrentUser() u: AuthUser) {
    return this.visits.invite(u, dto);
  }

  @Get('visits/mine')
  @ApiOperation({ summary: 'Mes visiteurs : rendez-vous du jour et à venir' })
  @ApiOkResponse({ type: [VisitDto] })
  mine(@CurrentUser() u: AuthUser) {
    return this.visits.mine(u);
  }

  @Post('visits/:id/cancel')
  @ApiOperation({ summary: 'Annuler un rendez-vous (hôte) ; le visiteur est prévenu par e-mail' })
  @ApiCreatedResponse({ type: VisitDto })
  cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.visits.cancel(u, id);
  }

  @Post('visits/:id/answer')
  @ApiOperation({ summary: 'Répondre au visiteur à l’accueil : recevoir, patienter (10, 20, 30 min) ou refuser (motif)' })
  @ApiCreatedResponse({ type: VisitDto })
  answer(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AnswerVisitDto, @CurrentUser() u: AuthUser) {
    return this.visits.answer(u, id, dto);
  }

  @Post('visits/:id/leave')
  @Roles(...FRONT_DESK)
  @ApiOperation({ summary: 'Accueil : le visiteur est reparti' })
  @ApiCreatedResponse({ type: VisitDto })
  leave(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.visits.leave(u, id);
  }

  @Get('agencies/:agencyId/visits')
  @Roles(...FRONT_DESK)
  @ApiOperation({ summary: 'Accueil : visites du jour (attendus, arrivés, reçus…)' })
  @ApiOkResponse({ type: [VisitDto] })
  forAgency(@Param('agencyId', ParseUUIDPipe) agencyId: string, @CurrentUser() u: AuthUser) {
    return this.visits.forAgency(u, agencyId);
  }

  @Get('agencies/:agencyId/visits/hosts')
  @Roles(...FRONT_DESK)
  @ApiOperation({ summary: 'Accueil : personnes de l’agence qu’un visiteur sans rendez-vous peut demander (noms seulement)' })
  @ApiOkResponse({ type: [HostDto] })
  async hostsForDesk(@Param('agencyId', ParseUUIDPipe) agencyId: string, @CurrentUser() u: AuthUser) {
    await this.access.assertAgency(u, agencyId);
    return this.visits.hosts(agencyId);
  }

  @Post('agencies/:agencyId/visits/check-in')
  @Roles(...FRONT_DESK)
  @ApiOperation({
    summary: 'Accueil : arrivée d’un visiteur (code de sa carte, lu au lecteur QR ou saisi)',
    description: 'Code inconnu : 404 ; déjà utilisé ou annulé : 409 ; autre jour (passé ou à venir) ou autre agence : 400. Le bon jour, l’heure ne bloque pas : l’hôte est prévenu avec l’écart (en avance, en retard) et décide.',
  })
  @ApiCreatedResponse({ type: VisitDto })
  async checkIn(@Param('agencyId', ParseUUIDPipe) agencyId: string, @Body() dto: CheckInDto, @CurrentUser() u: AuthUser, @Req() req: Request) {
    await this.access.assertAgency(u, agencyId);
    return this.visits.checkIn(agencyId, dto.code, publicBase(this.config, req), u);
  }

  @Post('agencies/:agencyId/visits/walk-in')
  @Roles(...FRONT_DESK)
  @ApiOperation({ summary: 'Accueil : visiteur sans rendez-vous ; la personne demandée est prévenue et répond' })
  @ApiCreatedResponse({ type: VisitDto })
  async walkIn(@Param('agencyId', ParseUUIDPipe) agencyId: string, @Body() dto: WalkInDto, @CurrentUser() u: AuthUser, @Req() req: Request) {
    await this.access.assertAgency(u, agencyId);
    return this.visits.walkIn(agencyId, dto, publicBase(this.config, req), u);
  }

  @Get('me/notifications')
  @ApiOperation({ summary: 'Ma messagerie : alertes reçues (copie des e-mails), les plus récentes d’abord' })
  @ApiOkResponse({ type: [NotificationDto] })
  notifications(@CurrentUser() u: AuthUser) {
    return this.visits.notificationsOf(u);
  }

  @Post('me/notifications/:id/read')
  @ApiOperation({ summary: 'Marquer une alerte comme lue' })
  read(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.visits.markRead(u, id);
  }
}

/** Borne : arrivée par QR code et demande sans rendez-vous, sans compte. */
@ApiTags('Borne et affichages')
@Public()
@UseGuards(KioskAccessGuard)
@ApiHeader({ name: DEVICE_TOKEN_HEADER, required: false, description: "Jeton d'appairage ; obligatoire si l'agence est verrouillée" })
@Controller('agencies/:agencyId/kiosk')
export class KioskVisitsController {
  constructor(
    private readonly visits: VisitsService,
    private readonly config: ConfigService,
  ) {}

  @Get('hosts')
  @ApiOperation({ summary: 'Personnes de l’agence qu’un visiteur peut demander (noms seulement)' })
  @ApiOkResponse({ type: [HostDto] })
  hosts(@Param('agencyId', ParseUUIDPipe) agencyId: string) {
    return this.visits.hosts(agencyId);
  }

  @Post('visits/check-in')
  @ApiOperation({ summary: 'Le visiteur présente sa carte (QR code) à la borne ; l’hôte est prévenu' })
  @ApiCreatedResponse({ type: KioskVisitDto })
  async checkIn(@Param('agencyId', ParseUUIDPipe) agencyId: string, @Body() dto: CheckInDto, @Req() req: Request) {
    const v = await this.visits.checkIn(agencyId, dto.code, publicBase(this.config, req));
    return { visitorName: v.visitorName, hostName: v.hostName, status: v.status };
  }

  @Post('visits/walk-in')
  @ApiOperation({ summary: 'Demande de visite sans rendez-vous, depuis la borne' })
  @ApiCreatedResponse({ type: KioskVisitDto })
  async walkIn(@Param('agencyId', ParseUUIDPipe) agencyId: string, @Body() dto: WalkInDto, @Req() req: Request) {
    const v = await this.visits.walkIn(agencyId, dto, publicBase(this.config, req), null);
    return { visitorName: v.visitorName, hostName: v.hostName, status: v.status };
  }
}

/** Lien personnel envoyé à l'hôte par e-mail : voir la visite et répondre sans se connecter. */
@ApiTags('Visites')
@Public()
@Controller('visits/by-token/:token')
export class VisitAnswerLinkController {
  constructor(private readonly visits: VisitsService) {}

  @Get()
  @ApiOperation({ summary: 'Visite liée au lien de réponse (sans le téléphone du visiteur)' })
  @ApiOkResponse({ type: VisitAnswerPageDto })
  page(@Param('token') token: string) {
    return this.visits.byToken(token);
  }

  @Post('answer')
  @ApiOperation({ summary: 'Répondre depuis le lien de l’e-mail ; après « recevoir » ou « refuser », 409' })
  @ApiCreatedResponse({ type: VisitAnswerPageDto })
  answer(@Param('token') token: string, @Body() dto: AnswerVisitDto) {
    return this.visits.answerByToken(token, dto);
  }
}
