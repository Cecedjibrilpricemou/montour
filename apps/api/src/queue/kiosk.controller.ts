import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBadRequestResponse, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/decorators.js';
import { QueueService } from './queue.service.js';
import { DisplayDto, KioskConfigDto, TakeTicketDto, TicketReceiptDto } from './queue.dto.js';

/**
 * Borne et affichages. Accessibles sans compte sur le réseau local de l'agence.
 * L'appairage des équipements par jeton (livrable 1.8) restreindra ces routes aux équipements enregistrés.
 */
@ApiTags('Borne et affichages')
@Public()
@Controller('agencies/:agencyId')
export class KioskController {
  constructor(private readonly queue: QueueService) {}

  @Get('kiosk')
  @ApiOperation({ summary: 'Configuration de la borne : services, priorités, langues' })
  @ApiOkResponse({ type: KioskConfigDto })
  kiosk(@Param('agencyId', ParseUUIDPipe) agencyId: string) {
    return this.queue.kioskConfig(agencyId);
  }

  @Post('tickets')
  @ApiOperation({ summary: 'Prendre un ticket (borne, accueil)', description: 'Renvoie le contenu du ticket imprimé.' })
  @ApiCreatedResponse({ type: TicketReceiptDto })
  @ApiBadRequestResponse({ description: 'Service inconnu ou données invalides' })
  async take(@Param('agencyId', ParseUUIDPipe) agencyId: string, @Body() dto: TakeTicketDto) {
    return this.queue.toReceipt(await this.queue.takeTicket({ agencyId, ...dto }));
  }

  @Get('display')
  @ApiOperation({ summary: 'Grand écran : dernier appel et 5 derniers appels' })
  @ApiOkResponse({ type: DisplayDto })
  display(@Param('agencyId', ParseUUIDPipe) agencyId: string) {
    return this.queue.recentCalls(agencyId, 5);
  }
}
