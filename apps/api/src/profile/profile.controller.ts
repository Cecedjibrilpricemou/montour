import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Req,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiBadRequestResponse,
  ApiCookieAuth,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { AuditService } from '../audit/audit.service.js';
import { AuthService } from '../auth/auth.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import { SESSION_COOKIE, readCookie, staffCookie } from '../auth/cookies.js';
import { CurrentUser } from '../auth/decorators.js';
import { SessionsService } from '../auth/sessions.service.js';
import { PhotosService } from '../admin/photos.service.js';
import {
  ChangePasswordDto,
  ClosedSessionsDto,
  LanguageDto,
  ProfileDto,
  SessionDto,
  UpdateProfileDto,
} from './profile.dto.js';
import { ProfileService } from './profile.service.js';

/**
 * « Mon profil », pour tout membre du personnel connecté : informations, nom, photo, mot de
 * passe, appareils connectés. L'e-mail et les rôles restent du ressort de l'administrateur.
 */
@ApiTags('Mon profil')
@ApiCookieAuth()
@Controller('me')
export class ProfileController {
  constructor(
    private readonly profile: ProfileService,
    private readonly sessions: SessionsService,
    private readonly auth: AuthService,
    private readonly photos: PhotosService,
    private readonly audit: AuditService,
    private readonly config: ConfigService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Mes informations' })
  @ApiOkResponse({ type: ProfileDto })
  get(@CurrentUser() u: AuthUser) {
    return this.profile.get(u.sub);
  }

  @Patch()
  @ApiOperation({ summary: 'Changer mon nom' })
  @ApiOkResponse({ type: ProfileDto })
  async update(@Body() dto: UpdateProfileDto, @CurrentUser() u: AuthUser) {
    const updated = await this.profile.rename(u.sub, dto.fullName);
    await this.audit.log(u, { organizationId: u.organizationId, action: 'profile.update', entity: 'user', entityId: u.sub, data: { fullName: dto.fullName } });
    return updated;
  }

  @Put('language')
  @ApiOperation({ summary: 'Choisir la langue de mon interface (français ou anglais)' })
  @ApiOkResponse({ type: ProfileDto })
  @ApiBadRequestResponse({ description: 'Langue non proposée' })
  setLanguage(@Body() dto: LanguageDto, @CurrentUser() u: AuthUser) {
    return this.profile.setLanguage(u.sub, dto.language);
  }

  @Get('photo')
  @ApiOperation({ summary: 'Ma photo', description: 'Enregistrée par `PUT /api/users/me/photo`.' })
  @ApiOkResponse({ description: 'Image JPEG, PNG ou WebP' })
  @ApiNotFoundResponse({ description: 'Aucune photo' })
  async photo(@CurrentUser() u: AuthUser, @Res({ passthrough: true }) res: Response) {
    const photo = await this.photos.get(u.sub);
    if (!photo) throw new NotFoundException('Aucune photo');
    res.setHeader('Cache-Control', 'private, no-cache');
    return new StreamableFile(photo.data, { type: photo.mime });
  }

  @Post('password')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Changer mon mot de passe',
    description: 'Les autres appareils sont déconnectés ; celui-ci reçoit une nouvelle session (cookie).',
  })
  @ApiNoContentResponse({ description: 'Mot de passe changé' })
  @ApiBadRequestResponse({ description: 'Mot de passe actuel incorrect, ou nouveau trop court ou identique' })
  async changePassword(
    @Body() dto: ChangePasswordDto,
    @CurrentUser() u: AuthUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.profile.changePassword(u.sub, dto.currentPassword, dto.newPassword);
    const { token } = await this.auth.openSession(u.sub, { ip: req.ip, userAgent: req.headers['user-agent'] });
    res.cookie(SESSION_COOKIE, token, { ...staffCookie(this.config), maxAge: this.sessions.ttlSeconds * 1000 });
    await this.audit.log(u, { organizationId: u.organizationId, action: 'profile.password', entity: 'user', entityId: u.sub });
  }

  @Get('sessions')
  @ApiOperation({ summary: 'Appareils où je suis connecté' })
  @ApiOkResponse({ type: SessionDto, isArray: true })
  listSessions(@CurrentUser() u: AuthUser, @Req() req: Request) {
    return this.sessions.list(u.sub, readCookie(req.headers.cookie, SESSION_COOKIE));
  }

  @Delete('sessions')
  @ApiOperation({ summary: 'Déconnecter tous mes autres appareils' })
  @ApiOkResponse({ type: ClosedSessionsDto })
  async closeOthers(@CurrentUser() u: AuthUser, @Req() req: Request) {
    const closed = await this.sessions.closeOthers(u.sub, readCookie(req.headers.cookie, SESSION_COOKIE)!);
    return { closed };
  }

  @Delete('sessions/:id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Déconnecter un de mes appareils' })
  @ApiNoContentResponse({ description: 'Appareil déconnecté' })
  @ApiBadRequestResponse({ description: 'C’est la session de cette page (utiliser « Déconnexion »)' })
  @ApiNotFoundResponse({ description: 'Session inconnue' })
  async closeOne(@Param('id') id: string, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const r = await this.sessions.closeOne(u.sub, id, readCookie(req.headers.cookie, SESSION_COOKIE));
    if (r === 'current') throw new BadRequestException('C’est cet appareil : utilisez « Déconnexion »');
    if (!r) throw new NotFoundException('Session inconnue');
  }
}
