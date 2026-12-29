import {
  Body,
  Controller,
  Get,
  Headers,
  NotFoundException,
  Post,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiCookieAuth,
  ApiBody,
  ApiCreatedResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { IsUUID } from 'class-validator';
import { AuditService } from '../audit/audit.service.js';
import { CurrentUser, Public, Roles } from '../auth/decorators.js';
import type { AuthUser } from '../auth/auth.types.js';
import { SyncSender } from './sync-sender.service.js';
import { SyncService } from './sync.service.js';
import { SYNC_TOKEN_HEADER } from './sync.types.js';

class IssueCredentialDto {
  @ApiProperty({ description: 'Identifiant du client, tel qu’il existe sur le serveur de l’agence' })
  @IsUUID()
  organizationId: string;
  @ApiProperty({ description: 'Identifiant de l’agence (page Administration → Équipements de l’agence)' })
  @IsUUID()
  agencyId: string;
}

class SyncCredentialDto {
  @ApiProperty({ description: 'À placer dans SYNC_TOKEN sur le serveur de l’agence. Montré une seule fois.' })
  token: string;
}

class SyncIdentityDto {
  @ApiProperty() organizationId: string;
  @ApiProperty() agencyId: string;
}

class SyncAgencyDto {
  @ApiProperty() agencyId: string;
  @ApiProperty() organizationId: string;
  @ApiPropertyOptional({ nullable: true, description: 'Connu après le premier envoi' })
  agencyName: string | null;
  @ApiPropertyOptional({ nullable: true, description: 'Dernier contact de l’agence (envoi ou simple vérification)' })
  lastSyncAt: Date | null;
}

class SyncStatusDto {
  @ApiProperty({ enum: ['agency', 'cloud'] }) mode: string;
  @ApiProperty({ description: 'CLOUD_URL et SYNC_TOKEN configurés (serveur d’agence)' })
  enabled: boolean;
  @ApiProperty({ description: 'Événements pas encore acceptés par le cloud' }) pending: number;
  @ApiPropertyOptional({ nullable: true }) lastAttemptAt: Date | null;
  @ApiPropertyOptional({ nullable: true }) lastSuccessAt: Date | null;
  @ApiPropertyOptional({ nullable: true }) lastError: string | null;
}

class SyncAppliedDto {
  @ApiProperty() tickets: number;
  @ApiProperty() events: number;
}

const tokenHeader = ApiHeader({
  name: SYNC_TOKEN_HEADER,
  required: true,
  description: 'Jeton de synchronisation de l’agence',
});

@ApiTags('Synchronisation cloud')
@Controller('sync')
export class SyncController {
  constructor(
    private readonly sync: SyncService,
    private readonly sender: SyncSender,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
  ) {}

  private cloudOnly() {
    if (this.config.get('APP_MODE') !== 'cloud') {
      throw new NotFoundException('Disponible seulement sur le serveur central');
    }
  }

  @Get('status')
  @ApiCookieAuth()
  @Roles('ADMIN', 'SUPERVISOR')
  @ApiOperation({ summary: 'État de l’envoi vers le cloud (serveur d’agence)' })
  @ApiOkResponse({ type: SyncStatusDto })
  async status() {
    return { ...this.sender.status(), pending: await this.sender.pendingCount() };
  }

  @Post('credentials')
  @ApiCookieAuth()
  @Roles('SUPER_ADMIN')
  @ApiOperation({
    summary: 'Autoriser une agence à envoyer son activité (cloud)',
    description: 'Délivre un nouveau jeton ; l’ancien jeton de cette agence cesse de fonctionner.',
  })
  @ApiCreatedResponse({ type: SyncCredentialDto })
  async issue(@Body() dto: IssueCredentialDto, @CurrentUser() u: AuthUser) {
    this.cloudOnly();
    const token = await this.sync.issueCredential(dto.organizationId, dto.agencyId);
    await this.audit.log(u, {
      organizationId: null,
      action: 'sync.credential',
      entity: 'agency',
      entityId: dto.agencyId,
      data: { organizationId: dto.organizationId },
    });
    return { token };
  }

  @Get('agencies')
  @ApiCookieAuth()
  @Roles('ADMIN', 'SUPERVISOR', 'AUDITOR')
  @ApiOperation({ summary: 'Agences reliées au cloud et date de leur dernier envoi (cloud)' })
  @ApiOkResponse({ type: [SyncAgencyDto] })
  agencies(@CurrentUser() u: AuthUser) {
    this.cloudOnly();
    return this.sync.listAgencies(u);
  }

  @Get('whoami')
  @Public()
  @tokenHeader
  @ApiOperation({ summary: 'Agence correspondant au jeton (cloud)' })
  @ApiOkResponse({ type: SyncIdentityDto })
  async whoami(@Headers(SYNC_TOKEN_HEADER) token?: string) {
    this.cloudOnly();
    const who = await this.sync.authenticate(token);
    await this.sync.touch(who.agencyId);
    return who;
  }

  @Post('batch')
  @Public()
  @tokenHeader
  @ApiOperation({
    summary: 'Recevoir un lot d’activité d’une agence (cloud)',
    description:
      'Envoyé par le serveur de l’agence. Contient le client, l’agence, ses services, guichets, motifs, ' +
      'les noms des agents cités, et l’état actuel des tickets avec leurs étapes et leur journal. ' +
      'Idempotent : rejouer un lot ne crée aucun doublon. Les clés inconnues (téléphone…) sont ignorées.',
  })
  @ApiBody({ schema: { type: 'object' } })
  @ApiCreatedResponse({ type: SyncAppliedDto })
  async batch(@Headers(SYNC_TOKEN_HEADER) token: string | undefined, @Body() body: unknown) {
    this.cloudOnly();
    return this.sync.apply(await this.sync.authenticate(token), body);
  }
}
