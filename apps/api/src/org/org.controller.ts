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
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AuditService } from '../audit/audit.service.js';
import { CurrentUser, Roles } from '../auth/decorators.js';
import type { AuthUser } from '../auth/auth.types.js';
import { OrgService } from './org.service.js';
import {
  AgencyCreatedDto,
  AgencyInputDto,
  ClientDto,
  ProvisionDto,
  ProvisionedDto,
} from './org.dto.js';

/** Clients (banques, hôpitaux, cliniques) : réservé au super-administrateur, sur le serveur de l'agence. */
@ApiTags('Clients')
@ApiCookieAuth()
@Roles('SUPER_ADMIN')
@Controller('organizations')
export class OrgController {
  constructor(
    private readonly org: OrgService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Clients, leurs agences et leurs administrateurs' })
  @ApiOkResponse({ type: [ClientDto] })
  list() {
    return this.org.listClients();
  }

  @Post('provision')
  @ApiOperation({
    summary: 'Créer un client complet à partir d’un modèle de secteur',
    description:
      'Organisation, première agence, services du modèle, guichets, motifs de rejet et premier ' +
      'administrateur, en une opération : tout ou rien.',
  })
  @ApiCreatedResponse({ type: ProvisionedDto })
  @ApiConflictResponse({ description: 'Un compte existe déjà avec cet e-mail' })
  async provision(@Body() dto: ProvisionDto, @CurrentUser() u: AuthUser) {
    const r = await this.org.provisionFromTemplate(dto);
    await this.audit.log(u, {
      organizationId: r.organization.id,
      action: 'organization.provision',
      entity: 'organization',
      entityId: r.organization.id,
      data: {
        name: r.organization.name,
        sector: r.organization.sector,
        agencyId: r.agency.id,
        counters: r.counters.length,
        adminId: r.admin?.id ?? null,
      },
    });
    return r;
  }

  @Post(':organizationId/agencies')
  @ApiOperation({ summary: 'Ajouter une agence à un client (services du modèle de son secteur)' })
  @ApiCreatedResponse({ type: AgencyCreatedDto })
  @ApiNotFoundResponse({ description: 'Client introuvable' })
  @ApiConflictResponse({ description: 'Code d’agence déjà utilisé chez ce client' })
  async addAgency(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Body() dto: AgencyInputDto,
    @CurrentUser() u: AuthUser,
  ) {
    const r = await this.org.addAgency(organizationId, dto);
    await this.audit.log(u, {
      organizationId,
      action: 'agency.create',
      entity: 'agency',
      entityId: r.agency.id,
      data: { code: r.agency.code, name: r.agency.name, counters: r.counters.length },
    });
    return r;
  }
}
