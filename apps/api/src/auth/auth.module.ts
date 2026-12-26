import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AccessService } from './access.service.js';
import { AuthController } from './auth.controller.js';
import { AuthGuard } from './auth.guard.js';
import { AuthService } from './auth.service.js';
import { SessionsService } from './sessions.service.js';
import { UsersService } from './users.service.js';

@Global()
@Module({
  controllers: [AuthController],
  providers: [
    UsersService,
    AuthService,
    SessionsService,
    AccessService,
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
  exports: [UsersService, AccessService, SessionsService],
})
export class AuthModule {}
