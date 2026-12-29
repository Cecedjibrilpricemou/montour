import { Body, Controller, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Roles } from '../auth/decorators.js';
import { OrgService } from './org.service.js';
import { ProvisionDto } from './org.dto.js';

@ApiTags('Administration')
@ApiBearerAuth()
@Controller('organizations')
export class OrgController {
  constructor(private readonly org: OrgService) {}

  @Post('provision')
  @Roles('SUPER_ADMIN')
  @ApiOperation({
    summary: 'Créer un client complet à partir d’un modèle de secteur',
    description:
      'Organisation, agence, services du modèle, guichets et motifs de rejet en une opération.',
  })
  @ApiCreatedResponse({ description: 'Client créé' })
  provision(@Body() dto: ProvisionDto) {
    return this.org.provisionFromTemplate(dto);
  }
}
