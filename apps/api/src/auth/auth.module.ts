import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { OtpService } from './otp.service.js';
import { AccessService } from './access.service.js';
import { AuthController } from './auth.controller.js';
import { AuthGuard } from './auth.guard.js';
import { AuthService } from './auth.service.js';
import { SessionsService } from './sessions.service.js';
import { UsersService } from './users.service.js';

@Global()
@Module({
  imports: [
    // Limite des tentatives de connexion par adresse IP (routes /api/auth seulement).
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        throttlers: [{ name: 'auth', ttl: 60_000, limit: config.get<number>('AUTH_RATE_LIMIT', 10) }],
        errorMessage: 'Trop de tentatives de connexion. Réessayez dans une minute.',
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    UsersService,
    AuthService,
    SessionsService,
    OtpService,
    AccessService,
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
  exports: [UsersService, AccessService, SessionsService, AuthService],
})
export class AuthModule {}
