import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { AccessService } from '../auth/access.service.js';
import { CurrentUser, Roles } from '../auth/decorators.js';
import type { AuthUser } from '../auth/auth.types.js';
import { ReportsService } from './reports.service.js';
import { reportFileName, toPdf, toXlsx } from './report-export.js';

@ApiTags('Supervision')
@ApiBearerAuth()
@Roles('SUPERVISOR', 'ADMIN', 'AUDITOR')
@Controller('agencies/:agencyId')
export class ReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly access: AccessService,
  ) {}

  @Get('dashboard')
  @ApiOperation({
    summary: 'Tableau de bord en direct de la journée',
    description:
      'En attente, en cours, servis, absents, attente et durée moyennes, guichets, par service et par agent.',
  })
  @ApiOkResponse({ description: 'Indicateurs de la journée' })
  async dashboard(
    @Param('agencyId', ParseUUIDPipe) agencyId: string,
    @CurrentUser() u: AuthUser,
  ) {
    await this.access.assertAgency(u, agencyId);
    return this.reports.dashboard(agencyId);
  }

  @Get('reports')
  @ApiOperation({
    summary: "Rapport d'activité sur une période (JSON, Excel ou PDF)",
  })
  @ApiQuery({
    name: 'from',
    required: false,
    example: '2026-12-01',
    description: 'AAAA-MM-JJ ; défaut : aujourd’hui',
  })
  @ApiQuery({
    name: 'to',
    required: false,
    example: '2026-12-31',
    description: 'AAAA-MM-JJ ; 366 jours maximum',
  })
  @ApiQuery({ name: 'format', required: false, enum: ['json', 'xlsx', 'pdf'] })
  @ApiProduces(
    'application/json',
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  )
  async report(
    @Param('agencyId', ParseUUIDPipe) agencyId: string,
    @CurrentUser() u: AuthUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('format') format: 'json' | 'xlsx' | 'pdf' = 'json',
  ) {
    await this.access.assertAgency(u, agencyId);
    const r = await this.reports.report(agencyId, from, to);
    if (format === 'xlsx') {
      return new StreamableFile(await toXlsx(r), {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        disposition: `attachment; filename="${reportFileName(r, 'xlsx')}"`,
      });
    }
    if (format === 'pdf') {
      return new StreamableFile(await toPdf(r), {
        type: 'application/pdf',
        disposition: `attachment; filename="${reportFileName(r, 'pdf')}"`,
      });
    }
    return r;
  }
}
