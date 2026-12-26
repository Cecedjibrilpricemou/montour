import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service.js';
import { SessionsService } from './sessions.service.js';
import { UsersService, toPublicUser } from './users.service.js';
import { CurrentUser, Public } from './decorators.js';
import { LoginDto, LoginResponseDto, UserDto } from './auth.dto.js';
import { SESSION_COOKIE, readCookie } from './cookies.js';
import type { AuthUser } from './auth.types.js';

@ApiTags('Authentification')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionsService,
    private readonly users: UsersService,
    private readonly config: ConfigService,
  ) {}

  /** Secure : forcé par COOKIE_SECURE, sinon dès que l'API sert elle-même en HTTPS. */
  private get secure(): boolean {
    const flag = this.config.get<string>('COOKIE_SECURE');
    return flag ? flag === 'true' : Boolean(this.config.get<string>('TLS_CERT_FILE'));
  }

  private cookieOptions() {
    return { httpOnly: true, sameSite: 'strict' as const, path: '/', secure: this.secure };
  }

  @Public()
  @Post('login')
  @ApiOperation({
    summary: 'Connexion (agents, chefs d’agence, administrateurs)',
    description:
      'Ouvre une session enregistrée en base et pose le cookie HttpOnly `qms_session` ' +
      '(SameSite=Strict, 12 h par défaut). Aucun jeton dans la réponse.',
  })
  @ApiCreatedResponse({ type: LoginResponseDto })
  @ApiUnauthorizedResponse({ description: 'E-mail ou mot de passe incorrect' })
  @ApiForbiddenResponse({ description: 'Requête venue d’une autre origine' })
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { token, user } = await this.auth.login(dto.email, dto.password, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
    res.cookie(SESSION_COOKIE, token, {
      ...this.cookieOptions(),
      maxAge: this.sessions.ttlSeconds * 1000,
    });
    return { user };
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  @ApiOperation({ summary: 'Déconnexion : ferme la session en base et efface le cookie' })
  @ApiNoContentResponse({ description: 'Session fermée (ou déjà absente)' })
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.sessions.revoke(readCookie(req.headers.cookie, SESSION_COOKIE));
    res.clearCookie(SESSION_COOKIE, this.cookieOptions());
  }

  @Get('me')
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Utilisateur connecté (vérifie la session au chargement de l’application)' })
  @ApiOkResponse({ type: UserDto })
  async me(@CurrentUser() user: AuthUser) {
    const u = await this.users.findById(user.sub);
    return u ? toPublicUser(u) : null;
  }
}
