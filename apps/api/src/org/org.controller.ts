import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
  ForbiddenException,
} from '@nestjs/common';
import type { Request } from 'express';
import { AccountAccessService } from '../auth/account-access.service.js';
import { generatePassword } from '../auth/password.js';
import {
  ApiBadGatewayResponse,
  ApiBadRequestResponse,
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
  ClientDocumentsDto,
  ClientDto,
  ProvisionDto,
  UpdateDocumentsDto,
  ProvisionedDto,
} from './org.dto.js';

/**
 * Clients (banques, hôpitaux, cliniques). L'éditeur (super-administrateur) crée le compte du client
 * et son administrateur ; l'administrateur du client crée ensuite ses agences.
 */
@ApiTags('Clients')
@ApiCookieAuth()
@Roles('SUPER_ADMIN')
@Controller('organizations')
export class OrgController {
  constructor(
    private readonly org: OrgService,
    private readonly audit: AuditService,
    private readonly accounts: AccountAccessService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Clients, leurs agences et leurs administrateurs' })
  @ApiOkResponse({ type: [ClientDto] })
  list() {
    return this.org.listClients();
  }

  @Post()
  @ApiOperation({
    summary: 'Créer un client et son administrateur',
    description:
      'Organisation (règles du modèle de son secteur), motifs de rejet par défaut et administrateur, ' +
      'en une opération. Le mot de passe de l’administrateur est généré et lui est envoyé par e-mail ' +
      'avec le lien de connexion ; si l’e-mail ne part pas, rien n’est créé (502). ' +
      'L’administrateur crée ensuite les agences du client.',
  })
  @ApiCreatedResponse({ type: ProvisionedDto })
  @ApiConflictResponse({ description: 'Un compte existe déjà avec cet e-mail' })
  @ApiBadGatewayResponse({ description: 'E-mail impossible à envoyer : rien n’a été créé' })
  async provision(@Body() dto: ProvisionDto, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const password = generatePassword();
    const loginUrl = this.accounts.loginUrl(req);
    const r = await this.org.createClient(
      { organizationName: dto.organizationName, sector: dto.sector, admin: { ...dto.admin, password }, documents: dto.documents },
      (admin) =>
        this.accounts.send(admin, 'welcome', password, loginUrl, dto.organizationName.trim(), 'rien n’a été créé'),
    );
    await this.audit.log(u, {
      organizationId: r.organization.id,
      action: 'organization.create',
      entity: 'organization',
      entityId: r.organization.id,
      data: {
        name: r.organization.name,
        sector: r.organization.sector,
        adminId: r.admin.id,
        documents: r.organization.documents.map((d) => d.code),
      },
    });
    return { ...r, accessSentTo: r.admin.email };
  }

  @Put(':organizationId/documents')
  @ApiOperation({
    summary: 'Dossier du client : pièces reçues',
    description:
      'Remplace la liste des pièces reçues (codes de la liste du secteur). Une pièce déjà reçue garde sa date de réception.',
  })
  @ApiOkResponse({ type: ClientDocumentsDto })
  @ApiBadRequestResponse({ description: 'Pièce inconnue pour ce secteur' })
  @ApiNotFoundResponse({ description: 'Client introuvable' })
  async updateDocuments(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Body() dto: UpdateDocumentsDto,
    @CurrentUser() u: AuthUser,
  ) {
    const r = await this.org.updateDocuments(organizationId, dto.received);
    await this.audit.log(u, {
      organizationId,
      action: 'organization.documents',
      entity: 'organization',
      entityId: organizationId,
      data: { received: r.documents.map((d) => d.code), added: r.added, removed: r.removed },
    });
    return { documents: r.documents };
  }

  @Post(':organizationId/agencies')
  @Roles('ADMIN')
  @ApiOperation({
    summary: 'Créer une agence (services du modèle du secteur, guichets)',
    description: 'Par l’administrateur du client (toutes agences) ou l’éditeur. Un administrateur d’agence ne crée pas d’agence (403).',
  })
  @ApiCreatedResponse({ type: AgencyCreatedDto })
  @ApiNotFoundResponse({ description: 'Client introuvable' })
  @ApiConflictResponse({ description: 'Code d’agence déjà utilisé chez ce client' })
  async addAgency(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Body() dto: AgencyInputDto,
    @CurrentUser() u: AuthUser,
  ) {
    if (!u.roles.includes('SUPER_ADMIN') && (u.organizationId !== organizationId || u.agencyId)) {
      throw new ForbiddenException('Seul l’administrateur du client crée ses agences');
    }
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
