import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { SkipThrottle } from '@nestjs/throttler';
import {
  ApiBadRequestResponse,
  ApiCreatedResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { Public } from '../auth/decorators.js';
import {
  DEVICE_TOKEN_HEADER,
  KioskAccessGuard,
} from '../devices/kiosk-access.guard.js';
import { QueueService } from './queue.service.js';
import { TicketThrottlerGuard } from './ticket-throttler.guard.js';
import {
  BrandDto,
  CounterDisplayDto,
  DisplayDto,
  KioskConfigDto,
  TakeTicketDto,
  TicketReceiptDto,
} from './queue.dto.js';

/**
 * Borne et affichages, sans compte utilisateur.
 * Si l'agence est « borne verrouillée », seuls les équipements enregistrés (jeton) y accèdent.
 */
@ApiTags('Borne et affichages')
@Public()
@UseGuards(KioskAccessGuard)
@ApiHeader({
  name: DEVICE_TOKEN_HEADER,
  required: false,
  description: "Jeton d'appairage ; obligatoire si l'agence est verrouillée",
})
@Controller('agencies/:agencyId')
export class KioskController {
  constructor(private readonly queue: QueueService) {}

  @Get('kiosk')
  @ApiOperation({
    summary: 'Configuration de la borne : services, priorités, langues',
  })
  @ApiOkResponse({ type: KioskConfigDto })
  kiosk(@Param('agencyId', ParseUUIDPipe) agencyId: string) {
    return this.queue.kioskConfig(agencyId);
  }

  @Get('brand')
  @ApiOperation({
    summary: 'Couleurs du client de l’agence (borne, écrans)',
    description: '`color` null : couleurs de la plateforme.',
  })
  @ApiOkResponse({ type: BrandDto })
  brand(@Param('agencyId', ParseUUIDPipe) agencyId: string) {
    return this.queue.agencyBrand(agencyId);
  }

  @Post('tickets')
  @UseGuards(TicketThrottlerGuard)
  @SkipThrottle({ auth: true })
  @ApiOperation({
    summary: 'Prendre un ticket (borne, accueil)',
    description:
      'Renvoie le contenu du ticket imprimé. Limité à TICKET_RATE_LIMIT tickets par minute et par borne (ou par adresse sans jeton) : au-delà, 429.',
  })
  @ApiTooManyRequestsResponse({ description: 'Trop de tickets demandés depuis cet appareil' })
  @ApiCreatedResponse({ type: TicketReceiptDto })
  @ApiBadRequestResponse({
    description: 'Service inconnu ou données invalides',
  })
  async take(
    @Param('agencyId', ParseUUIDPipe) agencyId: string,
    @Body() dto: TakeTicketDto,
  ) {
    return this.queue.toReceipt(
      await this.queue.takeTicket({ agencyId, ...dto }),
    );
  }

  @Get('counters/:counterId/display')
  @ApiOperation({ summary: 'Écran de guichet : numéro en cours, ouvert ou fermé' })
  @ApiOkResponse({ type: CounterDisplayDto })
  counterDisplay(
    @Param('agencyId', ParseUUIDPipe) agencyId: string,
    @Param('counterId', ParseUUIDPipe) counterId: string,
  ) {
    return this.queue.counterDisplay(agencyId, counterId);
  }

  @Get('counters/:counterId/agent-photo')
  @ApiOperation({
    summary: 'Photo de l’agent présent au guichet',
    description: 'Seulement si l’agence a choisi « nom et photo » et que le guichet est ouvert ou en pause.',
  })
  @ApiOkResponse({ description: 'Image JPEG, PNG ou WebP' })
  async agentPhoto(
    @Param('agencyId', ParseUUIDPipe) agencyId: string,
    @Param('counterId', ParseUUIDPipe) counterId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const photo = await this.queue.counterAgentPhoto(agencyId, counterId);
    res.setHeader('Content-Type', photo.mime);
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(photo.data);
  }

  @Get('display')
  @ApiOperation({ summary: 'Grand écran : dernier appel et 5 derniers appels' })
  @ApiOkResponse({ type: DisplayDto })
  display(@Param('agencyId', ParseUUIDPipe) agencyId: string) {
    return this.queue.recentCalls(agencyId, 5);
  }
}
