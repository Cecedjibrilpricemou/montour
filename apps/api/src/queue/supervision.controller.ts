import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { AccessService } from '../auth/access.service.js';
import { CurrentUser, Roles } from '../auth/decorators.js';
import type { AuthUser } from '../auth/auth.types.js';
import { QueueService } from './queue.service.js';
import { TicketDto } from './queue.dto.js';

@ApiTags('Supervision')
@ApiCookieAuth()
@Roles('SUPERVISOR', 'ADMIN', 'RECEPTION', 'AUDITOR')
@Controller()
export class SupervisionController {
  constructor(
    private readonly queue: QueueService,
    private readonly access: AccessService,
  ) {}

  @Get('agencies/:agencyId/queue')
  @ApiOperation({ summary: 'File en cours, dans l’ordre de passage' })
  @ApiQuery({ name: 'serviceId', required: false })
  @ApiOkResponse({ type: [TicketDto] })
  async list(
    @Param('agencyId', ParseUUIDPipe) agencyId: string,
    @CurrentUser() u: AuthUser,
    @Query('serviceId', new ParseUUIDPipe({ optional: true }))
    serviceId?: string,
  ) {
    await this.access.assertAgency(u, agencyId);
    return this.queue.getQueue(agencyId, serviceId);
  }

  @Get('tickets/:ticketId/events')
  @ApiOperation({ summary: 'Historique complet d’un ticket (audit)' })
  @Roles('SUPERVISOR', 'ADMIN', 'AUDITOR')
  async events(
    @Param('ticketId', ParseUUIDPipe) id: string,
    @CurrentUser() u: AuthUser,
  ) {
    await this.access.assertAgency(
      u,
      (await this.queue.getTicket(id)).agencyId,
    );
    return this.queue.listEvents(id);
  }
}
