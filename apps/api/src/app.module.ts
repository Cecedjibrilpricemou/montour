import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AdminModule } from './admin/admin.module.js';
import { AuditModule } from './audit/audit.module.js';
import { AuthModule } from './auth/auth.module.js';
import { validateEnv } from './config/env.js';
import { DbModule } from './db/db.module.js';
import { DevicesModule } from './devices/devices.module.js';
import { MailModule } from './mail/mail.module.js';
import { PlatformModule } from './platform/platform.module.js';
import { VisitsModule } from './visits/visits.module.js';
import { SectorsModule } from './sectors/sectors.module.js';
import { HealthController } from './health/health.controller.js';
import { OrgModule } from './org/org.module.js';
import { ProfileModule } from './profile/profile.module.js';
import { QueueModule } from './queue/queue.module.js';
import { RealtimeModule } from './realtime/realtime.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { SyncModule } from './sync/sync.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    DbModule,
    MailModule,
    AuditModule,
    AuthModule,
    AdminModule,
    ProfileModule,
    OrgModule,
    QueueModule,
    DevicesModule,
    ReportsModule,
    RealtimeModule,
    SyncModule,
    PlatformModule,
    SectorsModule,
    VisitsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
