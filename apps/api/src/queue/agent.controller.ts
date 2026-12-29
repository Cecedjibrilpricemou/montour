import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AccessService } from '../auth/access.service.js';
import { CurrentUser, Roles } from '../auth/decorators.js';
import type { AuthUser } from '../auth/auth.types.js';
import { CounterService } from './counter.service.js';
import { QueueService } from './queue.service.js';
import {
  AgentDeskDto,
  CommentDto,
  CounterDto,
  OptionalCommentDto,
  RejectTicketDto,
  TicketDto,
  TransferTicketDto,
} from './queue.dto.js';

const uuid = new ParseUUIDPipe();

@ApiTags('Poste agent')
@ApiCookieAuth()
@Roles('AGENT')
@Controller()
export class AgentController {
  constructor(
    private readonly queue: QueueService,
    private readonly counters: CounterService,
    private readonly access: AccessService,
  ) {}

  // ── Guichet ──

  @Post('counters/:counterId/open')
  @ApiOperation({
    summary: 'Ouvrir son guichet : les tickets commencent à arriver',
  })
  @ApiCreatedResponse({ type: CounterDto })
  open(
    @Param('counterId', uuid) counterId: string,
    @CurrentUser() u: AuthUser,
  ) {
    return this.counters.open(counterId, u.sub);
  }

  @Post('counters/:counterId/pause')
  @ApiOperation({ summary: 'Mettre son guichet en pause' })
  @ApiCreatedResponse({ type: CounterDto })
  pause(
    @Param('counterId', uuid) counterId: string,
    @CurrentUser() u: AuthUser,
  ) {
    return this.counters.pause(counterId, u.sub);
  }

  @Post('counters/:counterId/close')
  @ApiOperation({ summary: 'Fermer son guichet' })
  @ApiCreatedResponse({ type: CounterDto })
  close(
    @Param('counterId', uuid) counterId: string,
    @CurrentUser() u: AuthUser,
  ) {
    return this.counters.close(counterId, u.sub);
  }

  @Get('agent/current')
  @ApiOperation({
    summary: 'Ticket proposé à l’agent ou en cours à son guichet',
  })
  @ApiOkResponse({ type: TicketDto })
  current(@CurrentUser() u: AuthUser) {
    return this.queue.currentForAgent(u.sub);
  }

  @Get('agent/desk')
  @ApiOperation({
    summary: 'File des services du guichet de l’agent, prochains tickets, servis du jour',
  })
  @ApiOkResponse({ type: AgentDeskDto })
  desk(@CurrentUser() u: AuthUser) {
    return this.queue.agentDesk(u.sub);
  }

  // ── Décision et service ──

  @Post('tickets/:ticketId/accept')
  @ApiOperation({
    summary: 'Accepter le ticket proposé : appel au grand écran',
  })
  @ApiCreatedResponse({ type: TicketDto })
  accept(@Param('ticketId', uuid) id: string, @CurrentUser() u: AuthUser) {
    return this.queue.accept(id, u.sub);
  }

  @Post('tickets/:ticketId/reject')
  @ApiOperation({
    summary:
      'Rejeter avec motif et commentaire : retour en file, transfert ou annulation',
  })
  @ApiCreatedResponse({ type: TicketDto })
  reject(
    @Param('ticketId', uuid) id: string,
    @Body() dto: RejectTicketDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.queue.reject(id, u.sub, dto);
  }

  @Post('tickets/:ticketId/recall')
  @ApiOperation({ summary: 'Rappeler le numéro (3 appels maximum)' })
  @ApiCreatedResponse({ type: TicketDto })
  recall(@Param('ticketId', uuid) id: string, @CurrentUser() u: AuthUser) {
    return this.queue.recall(id, u.sub);
  }

  @Post('tickets/:ticketId/start')
  @ApiOperation({ summary: 'Le client est au guichet' })
  @ApiCreatedResponse({ type: TicketDto })
  start(@Param('ticketId', uuid) id: string, @CurrentUser() u: AuthUser) {
    return this.queue.start(id, u.sub);
  }

  @Post('tickets/:ticketId/close')
  @ApiOperation({ summary: 'Clôturer : durée du service enregistrée' })
  @ApiCreatedResponse({ type: TicketDto })
  finish(@Param('ticketId', uuid) id: string, @CurrentUser() u: AuthUser) {
    return this.queue.close(id, u.sub);
  }

  @Post('tickets/:ticketId/no-show')
  @ApiOperation({ summary: 'Client absent après les appels' })
  @ApiCreatedResponse({ type: TicketDto })
  noShow(@Param('ticketId', uuid) id: string, @CurrentUser() u: AuthUser) {
    return this.queue.noShow(id, u.sub);
  }

  @Post('tickets/:ticketId/transfer')
  @ApiOperation({ summary: 'Transférer vers un autre service (même ticket)' })
  @ApiCreatedResponse({ type: TicketDto })
  @Roles('AGENT', 'RECEPTION', 'SUPERVISOR')
  async transfer(
    @Param('ticketId', uuid) id: string,
    @Body() dto: TransferTicketDto,
    @CurrentUser() u: AuthUser,
  ) {
    await this.access.assertAgency(
      u,
      (await this.queue.getTicket(id)).agencyId,
    );
    return this.queue.transfer(id, u.sub, dto.targetServiceId);
  }

  @Post('tickets/:ticketId/hold')
  @ApiOperation({ summary: 'Mettre le ticket en attente' })
  @ApiCreatedResponse({ type: TicketDto })
  @Roles('AGENT', 'RECEPTION', 'SUPERVISOR')
  async hold(
    @Param('ticketId', uuid) id: string,
    @Body() dto: OptionalCommentDto,
    @CurrentUser() u: AuthUser,
  ) {
    await this.access.assertAgency(
      u,
      (await this.queue.getTicket(id)).agencyId,
    );
    return this.queue.hold(id, u.sub, dto.comment);
  }

  @Post('tickets/:ticketId/requeue')
  @ApiOperation({ summary: 'Remettre en file un ticket en attente' })
  @ApiCreatedResponse({ type: TicketDto })
  @Roles('AGENT', 'RECEPTION', 'SUPERVISOR')
  async requeue(
    @Param('ticketId', uuid) id: string,
    @CurrentUser() u: AuthUser,
  ) {
    await this.access.assertAgency(
      u,
      (await this.queue.getTicket(id)).agencyId,
    );
    return this.queue.requeue(id, u.sub);
  }

  @Post('tickets/:ticketId/cancel')
  @ApiOperation({ summary: 'Annuler un ticket (commentaire obligatoire)' })
  @ApiCreatedResponse({ type: TicketDto })
  @Roles('AGENT', 'RECEPTION', 'SUPERVISOR')
  async cancel(
    @Param('ticketId', uuid) id: string,
    @Body() dto: CommentDto,
    @CurrentUser() u: AuthUser,
  ) {
    await this.access.assertAgency(
      u,
      (await this.queue.getTicket(id)).agencyId,
    );
    return this.queue.cancel(id, u.sub, dto.comment);
  }
}
