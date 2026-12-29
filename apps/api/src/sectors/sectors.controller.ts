import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AuditService } from '../audit/audit.service.js';
import { CurrentUser, Roles } from '../auth/decorators.js';
import type { AuthUser } from '../auth/auth.types.js';
import { CreateSectorDto, SectorDto, UpdateSectorDto } from './sectors.dto.js';
import { SectorsService, type SectorView } from './sectors.service.js';

/** Ce que l'on renvoie d'un secteur (les règles internes restent côté serveur). */
const out = ({ rules: _r, ...s }: SectorView) => s;

/**
 * Secteurs d'activité des clients (Paramètres → Secteurs) : banque, hôpital, clinique fournis ;
 * l'éditeur en ajoute (école, mairie…) avec leurs services, leurs priorités et leurs pièces.
 */
@ApiTags('Secteurs d’activité')
@ApiCookieAuth()
@Roles('SUPER_ADMIN')
@Controller('sectors')
export class SectorsController {
  constructor(
    private readonly sectors: SectorsService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Secteurs, dans l’ordre des menus, avec leur nombre de clients' })
  @ApiOkResponse({ type: [SectorDto] })
  async list() {
    return (await this.sectors.list()).map(out);
  }

  @Post()
  @ApiOperation({
    summary: 'Ajouter un secteur',
    description: 'Le code est tiré du nom (« École » → ECOLE), comme celui de chaque pièce. Les règles de file sont celles de la plateforme (numéro seul, relance à 30 s, 3 appels).',
  })
  @ApiCreatedResponse({ type: SectorDto })
  @ApiBadRequestResponse({ description: 'Saisie refusée (nom, couleur, pictogramme, services, pièces)' })
  @ApiConflictResponse({ description: 'Un secteur porte déjà ce nom' })
  async create(@Body() dto: CreateSectorDto, @CurrentUser() u: AuthUser) {
    const s = await this.sectors.create(dto);
    await this.audit.log(u, { organizationId: null, action: 'sector.create', entity: 'sector', entityId: s.code, data: { label: s.label } });
    return out(s);
  }

  @Patch(':code')
  @ApiOperation({
    summary: 'Modifier un secteur, le désactiver ou le réactiver',
    description: 'Vaut pour les clients et les agences créés ensuite ; les pièces du dossier s’appliquent aussi aux clients existants. Le code ne change pas.',
  })
  @ApiOkResponse({ type: SectorDto })
  @ApiNotFoundResponse({ description: 'Secteur introuvable' })
  async update(@Param('code') code: string, @Body() dto: UpdateSectorDto, @CurrentUser() u: AuthUser) {
    const s = await this.sectors.update(code, dto);
    await this.audit.log(u, {
      organizationId: null,
      action: 'sector.update',
      entity: 'sector',
      entityId: s.code,
      data: { fields: Object.keys(dto) },
    });
    return out(s);
  }

  @Delete(':code')
  @HttpCode(204)
  @ApiOperation({ summary: 'Supprimer un secteur ajouté, sans client' })
  @ApiNoContentResponse({ description: 'Secteur supprimé' })
  @ApiBadRequestResponse({ description: 'Secteur fourni avec la plateforme : à désactiver' })
  @ApiConflictResponse({ description: 'Le secteur a des clients : à désactiver' })
  async remove(@Param('code') code: string, @CurrentUser() u: AuthUser) {
    const s = await this.sectors.remove(code);
    await this.audit.log(u, { organizationId: null, action: 'sector.remove', entity: 'sector', entityId: s.code, data: { label: s.label } });
  }
}
