import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { CloudReadOnlyMiddleware } from './cloud-read-only.middleware.js';
import { SyncSender } from './sync-sender.service.js';
import { SyncController } from './sync.controller.js';
import { SyncService } from './sync.service.js';

/** Synchronisation agence → cloud (envoi côté agence, réception côté serveur central). */
@Module({
  controllers: [SyncController],
  providers: [SyncService, SyncSender],
  exports: [SyncSender],
})
export class SyncModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(CloudReadOnlyMiddleware).forRoutes('{*path}');
  }
}
