import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { validateEnv } from './config/env.js';
import { DbModule } from './db/db.module.js';
import { OrgModule } from './org/org.module.js';
import { QueueModule } from './queue/queue.module.js';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }), DbModule, OrgModule, QueueModule],
})
export class AppModule {}
