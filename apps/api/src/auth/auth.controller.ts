import { Body, Controller, Get, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { AuthService } from './auth.service.js';
import { UsersService, toPublicUser } from './users.service.js';
import { CurrentUser, Public } from './decorators.js';
import { LoginDto, LoginResponseDto, UserDto } from './auth.dto.js';
import type { AuthUser } from './auth.types.js';

@ApiTags('Authentification')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly users: UsersService,
  ) {}

  @Public()
  @Post('login')
  @ApiOperation({
    summary: 'Connexion (agents, chefs d’agence, administrateurs)',
  })
  @ApiCreatedResponse({ type: LoginResponseDto })
  @ApiUnauthorizedResponse({ description: 'E-mail ou mot de passe incorrect' })
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto.email, dto.password);
  }

  @Get('me')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Utilisateur connecté' })
  @ApiOkResponse({ type: UserDto })
  async me(@CurrentUser() user: AuthUser) {
    const u = await this.users.findById(user.sub);
    return u ? toPublicUser(u) : null;
  }
}
