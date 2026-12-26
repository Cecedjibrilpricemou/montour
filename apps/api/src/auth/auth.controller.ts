import { Body, Controller, Get, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiAcceptedResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { SkipThrottle, ThrottlerGuard } from '@nestjs/throttler';
import type { CookieOptions, Request, Response } from 'express';
import { AuthService } from './auth.service.js';
import { OtpService } from './otp.service.js';
import { SessionsService } from './sessions.service.js';
import { UsersService, toPublicUser } from './users.service.js';
import { CurrentUser, Public } from './decorators.js';
import {
  LoginDto,
  LoginResponseDto,
  OtpChallengeDto,
  OtpResendDto,
  OtpResendResponseDto,
  OtpVerifyDto,
  UserDto,
} from './auth.dto.js';
import { SESSION_COOKIE, TRUSTED_COOKIE, readCookie } from './cookies.js';
import type { AuthUser } from './auth.types.js';

@ApiTags('Authentification')
@Controller('auth')
@UseGuards(ThrottlerGuard)
@ApiTooManyRequestsResponse({ description: 'Trop de tentatives depuis cette adresse (AUTH_RATE_LIMIT par minute)' })
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly otp: OtpService,
    private readonly sessions: SessionsService,
    private readonly users: UsersService,
    private readonly config: ConfigService,
  ) {}

  /** Secure : forcé par COOKIE_SECURE, sinon dès que l'API sert elle-même en HTTPS. */
  private get secure(): boolean {
    const flag = this.config.get<string>('COOKIE_SECURE');
    return flag ? flag === 'true' : Boolean(this.config.get<string>('TLS_CERT_FILE'));
  }

  private cookie(path = '/'): CookieOptions {
    return { httpOnly: true, sameSite: 'strict', path, secure: this.secure };
  }

  private meta(req: Request) {
    return { ip: req.ip, userAgent: req.headers['user-agent'] };
  }

  /** Ouvre la session et pose le cookie ; éventuellement, retient ce poste comme poste de confiance. */
  private async signIn(userId: string, req: Request, res: Response, trustDevice = false) {
    const { token, user } = await this.auth.openSession(userId, this.meta(req));
    res.cookie(SESSION_COOKIE, token, { ...this.cookie(), maxAge: this.sessions.ttlSeconds * 1000 });
    if (trustDevice && this.otp.enabled && this.otp.trustDays > 0) {
      const existing = OtpService.parseTrusted(readCookie(req.headers.cookie, TRUSTED_COOKIE));
      const value = await this.otp.trust(user.id, existing, req.headers['user-agent']);
      res.cookie(TRUSTED_COOKIE, value, { ...this.cookie('/api/auth'), maxAge: this.otp.trustDays * 86_400_000 });
    }
    return { user };
  }

  @Public()
  @Post('login')
  @ApiOperation({
    summary: 'Connexion (agents, chefs d’agence, administrateurs)',
    description:
      'Mot de passe correct : **201** avec `{ user }` et le cookie HttpOnly `qms_session` ; ou, si le ' +
      'code par e-mail est activé (`OTP_MODE=email`) et que ce navigateur n’est pas un poste de ' +
      'confiance, **202** avec un défi à renvoyer à `POST /api/auth/otp/verify` avec le code reçu.',
  })
  @ApiCreatedResponse({ type: LoginResponseDto })
  @ApiAcceptedResponse({ type: OtpChallengeDto, description: 'Code envoyé par e-mail' })
  @ApiUnauthorizedResponse({ description: 'E-mail ou mot de passe incorrect' })
  @ApiServiceUnavailableResponse({ description: 'Le code n’a pas pu être envoyé (Internet, Brevo)' })
  @ApiForbiddenResponse({ description: 'Requête venue d’une autre origine' })
  async login(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const user = await this.auth.checkPassword(dto.email, dto.password);
    if (this.otp.enabled) {
      const trusted = OtpService.parseTrusted(readCookie(req.headers.cookie, TRUSTED_COOKIE));
      if (!(await this.otp.isTrusted(user.id, trusted))) {
        res.status(202);
        return this.otp.start(user);
      }
    }
    return this.signIn(user.id, req, res);
  }

  @Public()
  @Post('otp/verify')
  @ApiOperation({ summary: 'Deuxième étape : code reçu par e-mail', description: '5 essais par code ; ouvre la session (cookie).' })
  @ApiCreatedResponse({ type: LoginResponseDto })
  @ApiUnauthorizedResponse({ description: 'Code incorrect, expiré ou déjà utilisé' })
  async verifyOtp(@Body() dto: OtpVerifyDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const userId = await this.otp.verify(dto.challenge, dto.code);
    return this.signIn(userId, req, res, dto.trustDevice);
  }

  @Public()
  @Post('otp/resend')
  @ApiOperation({ summary: 'Renvoyer un nouveau code', description: 'Après 60 s ; 5 envois au plus par connexion.' })
  @ApiCreatedResponse({ type: OtpResendResponseDto })
  @ApiServiceUnavailableResponse({ description: 'Le code n’a pas pu être envoyé' })
  resendOtp(@Body() dto: OtpResendDto) {
    return this.otp.resend(dto.challenge);
  }

  @Public()
  @SkipThrottle()
  @Post('logout')
  @HttpCode(204)
  @ApiOperation({ summary: 'Déconnexion : ferme la session en base et efface le cookie' })
  @ApiNoContentResponse({ description: 'Session fermée (ou déjà absente)' })
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.sessions.revoke(readCookie(req.headers.cookie, SESSION_COOKIE));
    res.clearCookie(SESSION_COOKIE, this.cookie());
  }

  @SkipThrottle()
  @Get('me')
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Utilisateur connecté (vérifie la session au chargement de l’application)' })
  @ApiOkResponse({ type: UserDto })
  async me(@CurrentUser() user: AuthUser) {
    const u = await this.users.findById(user.sub);
    return u ? toPublicUser(u) : null;
  }
}
