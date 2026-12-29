import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Req,
  Res,
  StreamableFile,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { formatSize, MAX_DOCUMENT_BYTES } from '@qms/shared';
import type { Request, Response } from 'express';
import { AccountAccessService } from '../auth/account-access.service.js';
import { generatePassword } from '../auth/password.js';
import {
  ApiBadGatewayResponse,
  ApiBadRequestResponse,
  ApiBody,
  ApiConsumes,
  ApiCookieAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import { AuditService } from '../audit/audit.service.js';
import { CurrentUser, Roles } from '../auth/decorators.js';
import type { AuthUser } from '../auth/auth.types.js';
import { OrgService } from './org.service.js';
import {
  AgencyCreatedDto,
  AgencyInputDto,
  BrandDto,
  ClientDocumentDto,
  ClientDto,
  ProvisionDto,
  ProvisionedDto,
} from './org.dto.js';
import { DocumentUploadInterceptor, type UploadedDocument } from './document-upload.js';

/** Formulaire de création d'un client, pour Swagger. */
const PROVISION_FORM = {
  type: 'object',
  required: ['organizationName', 'sector', 'admin[email]', 'admin[fullName]'],
  properties: {
    organizationName: { type: 'string', example: 'Banque Exemple de Guinée' },
    sector: { type: 'string', example: 'BANK', description: 'Code d’un secteur actif (GET /api/sectors)' },
    brandColor: { type: 'string', example: '#c8102e', description: 'Couleur principale, facultative' },
    accentColor: { type: 'string', example: '#ffffff', description: 'Couleur secondaire, facultative' },
    'admin[email]': { type: 'string', format: 'email', example: 'admin@banque.gn' },
    'admin[fullName]': { type: 'string', example: 'Mariama Diallo' },
    RCCM: { type: 'string', format: 'binary', description: 'Une pièce : le champ porte son code' },
    CONTRAT: { type: 'string', format: 'binary' },
  },
};

/** Nom de fichier sans accent pour l'ancien paramètre `filename` (le vrai nom suit en UTF-8). */
const asciiName = (name: string) =>
  name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');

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
  @UseInterceptors(DocumentUploadInterceptor)
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: PROVISION_FORM })
  @ApiOperation({
    summary: 'Créer un client, son administrateur et son dossier',
    description:
      'Formulaire multipart : champs du client, et un fichier par pièce du dossier, nommé par son code ' +
      '(liste du secteur, voir docs/api.md). Refusé (400) tant qu’une pièce obligatoire manque ; ' +
      `PDF, JPEG ou PNG reconnus à leur contenu, ${formatSize(MAX_DOCUMENT_BYTES)} au plus par fichier (413). ` +
      'Le mot de passe de l’administrateur est généré et lui est envoyé par e-mail avec le lien de ' +
      'connexion ; si l’e-mail ne part pas, rien n’est créé (502). L’administrateur crée ensuite les ' +
      'agences du client.',
  })
  @ApiCreatedResponse({ type: ProvisionedDto })
  @ApiBadRequestResponse({ description: 'Dossier incomplet, pièce inconnue, fichier vide ou d’un format refusé' })
  @ApiPayloadTooLargeResponse({ description: `Fichier de plus de ${formatSize(MAX_DOCUMENT_BYTES)}` })
  @ApiConflictResponse({ description: 'Un compte existe déjà avec cet e-mail' })
  @ApiBadGatewayResponse({ description: 'E-mail impossible à envoyer : rien n’a été créé' })
  async provision(
    @Body() dto: ProvisionDto,
    @UploadedFiles() files: UploadedDocument[] | undefined,
    @CurrentUser() u: AuthUser,
    @Req() req: Request,
  ) {
    const password = generatePassword();
    const loginUrl = this.accounts.loginUrl(req);
    const r = await this.org.createClient(
      {
        organizationName: dto.organizationName,
        sector: dto.sector,
        brandColor: dto.brandColor,
        accentColor: dto.accentColor,
        admin: { ...dto.admin, password },
      },
      files ?? [],
      u.sub,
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
        documents: r.documents.map((d) => ({ code: d.code, filename: d.filename, size: d.size })),
      },
    });
    return { ...r, accessSentTo: r.admin.email };
  }

  @Patch(':organizationId/brand')
  @ApiOperation({
    summary: 'Couleurs du client',
    description: 'Couleur principale et accent (#rrggbb) ; `null` ou absente : celles de la plateforme. Ses interfaces (personnel, borne, écrans) s’habillent à leur prochain chargement.',
  })
  @ApiOkResponse({ type: BrandDto })
  @ApiNotFoundResponse({ description: 'Client introuvable' })
  async brand(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Body() dto: BrandDto,
    @CurrentUser() u: AuthUser,
  ) {
    const colors = await this.org.updateBrand(organizationId, {
      brandColor: dto.brandColor ?? null,
      accentColor: dto.accentColor ?? null,
    });
    await this.audit.log(u, { organizationId, action: 'organization.brand', entity: 'organization', entityId: organizationId, data: { ...colors } });
    return colors;
  }

  @Put(':organizationId/documents/:code')
  @UseInterceptors(DocumentUploadInterceptor)
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' } } },
  })
  @ApiOperation({
    summary: 'Déposer ou remplacer le fichier d’une pièce du dossier',
    description: `Champ \`file\` : PDF, JPEG ou PNG, ${formatSize(MAX_DOCUMENT_BYTES)} au plus. Remplace le fichier déjà déposé.`,
  })
  @ApiOkResponse({ type: ClientDocumentDto })
  @ApiBadRequestResponse({ description: 'Aucun fichier, fichier vide, format refusé ou pièce inconnue pour ce secteur' })
  @ApiPayloadTooLargeResponse({ description: `Fichier de plus de ${formatSize(MAX_DOCUMENT_BYTES)}` })
  @ApiNotFoundResponse({ description: 'Client introuvable' })
  async putDocument(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('code') code: string,
    @UploadedFiles() files: UploadedDocument[] | undefined,
    @CurrentUser() u: AuthUser,
  ) {
    const file = files?.find((f) => f.fieldname === 'file') ?? files?.[0];
    const { document, replaced } = await this.org.putDocument(organizationId, code, file, u.sub);
    await this.audit.log(u, {
      organizationId,
      action: 'organization.document',
      entity: 'organization',
      entityId: organizationId,
      data: { code, filename: document.filename, size: document.size, replaced },
    });
    return document;
  }

  @Get(':organizationId/documents/:code')
  @ApiOperation({ summary: 'Télécharger le fichier d’une pièce du dossier' })
  @ApiProduces('application/pdf', 'image/jpeg', 'image/png')
  @ApiOkResponse({ description: 'Le fichier déposé' })
  @ApiNotFoundResponse({ description: 'Client introuvable, ou pièce pas encore déposée' })
  async getDocument(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('code') code: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const d = await this.org.getDocument(organizationId, code);
    // Ouvert dans le navigateur, sans exécution possible : format imposé, page isolée.
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', 'sandbox; default-src \'none\'; img-src \'self\'; object-src \'self\'');
    res.setHeader('Cache-Control', 'private, no-store');
    return new StreamableFile(d.data, {
      type: d.mime,
      length: d.size,
      disposition: `inline; filename="${asciiName(d.filename)}"; filename*=UTF-8''${encodeURIComponent(d.filename)}`,
    });
  }

  @Delete(':organizationId/documents/:code')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Retirer une pièce conseillée du dossier',
    description: 'Une pièce obligatoire ne se retire pas (400) : on remplace son fichier.',
  })
  @ApiNoContentResponse({ description: 'Pièce retirée' })
  @ApiBadRequestResponse({ description: 'Pièce obligatoire' })
  @ApiNotFoundResponse({ description: 'Client introuvable, ou pièce pas encore déposée' })
  async removeDocument(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('code') code: string,
    @CurrentUser() u: AuthUser,
  ) {
    const removed = await this.org.removeDocument(organizationId, code);
    await this.audit.log(u, {
      organizationId,
      action: 'organization.document.remove',
      entity: 'organization',
      entityId: organizationId,
      data: { code, filename: removed.filename },
    });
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
