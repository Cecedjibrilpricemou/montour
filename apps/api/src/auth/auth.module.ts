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
import { AccountAccessService } from './account-access.service.js';
import { UsersService } from './users.service.js';
import { SuperAdminBootstrap } from './super-admin-bootstrap.js';

@Global()
@Module({
  imports: [
    // Limites par minute : tentatives de connexion par adresse IP (routes /api/auth), tickets par
    // borne ou par adresse (prise de ticket). Chaque route ignore la limite qui ne la concerne pas.
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        throttlers: [
          { name: 'auth', ttl: 60_000, limit: config.get<number>('AUTH_RATE_LIMIT', 10) },
          { name: 'tickets', ttl: 60_000, limit: config.get<number>('TICKET_RATE_LIMIT', 30) },
        ],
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
    AccountAccessService,
    SuperAdminBootstrap,
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
  exports: [UsersService, AccessService, SessionsService, AuthService, AccountAccessService],
})
export class AuthModule {}
