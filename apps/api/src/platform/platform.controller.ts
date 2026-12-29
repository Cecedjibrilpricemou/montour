import { BadGatewayException, Controller, Get, Logger, Post } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiBadGatewayResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiTags,
} from '@nestjs/swagger';
import { DOCUMENT_TYPES, MAX_DOCUMENT_BYTES } from '@qms/shared';
import { eq } from 'drizzle-orm';
import { AuditService } from '../audit/audit.service.js';
import { CurrentUser, Roles } from '../auth/decorators.js';
import type { AuthUser } from '../auth/auth.types.js';
import { InjectDb, type Db } from '../db/db.module.js';
import { users } from '../db/schema.js';
import { Mailer } from '../mail/mailer.js';
import { testEmail } from './test-email.js';

class MailSettingsDto {
  @ApiProperty({ enum: ['none', 'brevo', 'log'], description: 'Service d’envoi des e-mails' }) service: string;
  @ApiProperty({ description: 'Les e-mails partent (accès des comptes, codes de connexion)' }) ready: boolean;
  @ApiProperty() senderName: string;
  @ApiProperty({ nullable: true, type: String }) senderEmail: string | null;
}
class DocumentRulesDto {
  @ApiProperty({ example: 5242880 }) maxBytes: number;
  @ApiProperty({ type: [String] }) types: string[];
}
class PlatformSettingsDto {
  @ApiProperty({ enum: ['agency', 'cloud'] }) mode: string;
  @ApiProperty({ nullable: true, type: String, description: 'Adresse publique utilisée dans les e-mails' }) publicUrl: string | null;
  @ApiProperty({ type: MailSettingsDto }) mail: MailSettingsDto;
  @ApiProperty({ description: 'Code à usage unique envoyé par e-mail à la connexion' }) loginCode: boolean;
  @ApiProperty({ description: 'Durée d’une session du personnel, en heures' }) sessionHours: number;
  @ApiProperty({ description: 'Bornes et écrans réservés aux équipements enregistrés, pour toutes les agences' }) kioskLockForced: boolean;
  @ApiProperty({ description: 'Serveur d’agence relié à un serveur central' }) centralServer: boolean;
  @ApiProperty({ type: DocumentRulesDto }) documents: DocumentRulesDto;
}

/**
 * Paramètres de la plateforme, pour l'éditeur. Ils se règlent au déploiement (variables
 * d'environnement, Dokploy) : ici on les lit en clair, sans aucun secret, et on vérifie l'envoi des
 * e-mails en s'en envoyant un.
 */
@ApiTags('Plateforme')
@ApiCookieAuth()
@Roles('SUPER_ADMIN')
@Controller('platform')
export class PlatformController {
  private readonly logger = new Logger(PlatformController.name);

  constructor(
    private readonly config: ConfigService,
    private readonly mailer: Mailer,
    private readonly audit: AuditService,
    @InjectDb() private readonly db: Db,
  ) {}

  @Get('settings')
  @ApiOperation({ summary: 'Réglages de la plateforme, en clair (aucune clé ni jeton)' })
  @ApiOkResponse({ type: PlatformSettingsDto })
  settings(): PlatformSettingsDto {
    const get = <T>(key: string) => this.config.get<T>(key);
    const service = get<string>('MAIL_TRANSPORT') ?? 'none';
    return {
      mode: get<string>('APP_MODE') ?? 'agency',
      publicUrl: get<string>('PUBLIC_URL') ?? null,
      mail: {
        service,
        ready: service !== 'none',
        senderName: get<string>('MAIL_FROM_NAME') ?? "MonTour — File d'attente",
        senderEmail: get<string>('MAIL_FROM') ?? null,
      },
      loginCode: get<string>('OTP_MODE') === 'email',
      sessionHours: Number(get<number>('SESSION_TTL_HOURS') ?? 12),
      kioskLockForced: get<string>('KIOSK_LOCK_FORCED') === 'true',
      centralServer: !!get<string>('CLOUD_URL') && !!get<string>('SYNC_TOKEN'),
      documents: { maxBytes: MAX_DOCUMENT_BYTES, types: [...DOCUMENT_TYPES] },
    };
  }

  @Post('test-email')
  @ApiOperation({ summary: 'M’envoyer un e-mail de test', description: 'À l’adresse de l’éditeur connecté.' })
  @ApiCreatedResponse({ schema: { properties: { sentTo: { type: 'string' } } } })
  @ApiBadGatewayResponse({ description: 'E-mail impossible à envoyer' })
  async testEmail(@CurrentUser() u: AuthUser) {
    const [me] = await this.db.select({ email: users.email, fullName: users.fullName }).from(users).where(eq(users.id, u.sub));
    const sender = this.config.get<string>('MAIL_FROM_NAME') ?? "MonTour — File d'attente";
    try {
      await this.mailer.send(
        testEmail({ to: { email: me!.email, name: me!.fullName }, sender, publicUrl: this.config.get<string>('PUBLIC_URL') ?? null }),
      );
    } catch (e) {
      this.logger.error(`E-mail de test non envoyé à ${me!.email} : ${e instanceof Error ? e.message : String(e)}`);
      throw new BadGatewayException(
        `L’e-mail de test n’a pas pu être envoyé à ${me!.email}. Vérifiez le service d’envoi avec l’équipe technique, puis réessayez.`,
      );
    }
    await this.audit.log(u, { organizationId: null, action: 'platform.test-email', entity: 'platform', data: { to: me!.email } });
    return { sentTo: me!.email };
  }
}
