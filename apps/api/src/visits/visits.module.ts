import { Module } from '@nestjs/common';
import { DevicesModule } from '../devices/devices.module.js';
import { QueueModule } from '../queue/queue.module.js';
import { KioskVisitsController, VisitAnswerLinkController, VisitsController } from './visits.controller.js';
import { VisitFollowUpScheduler } from './visit-follow-up.scheduler.js';
import { VisitsService } from './visits.service.js';

@Module({
  imports: [QueueModule, DevicesModule],
  controllers: [VisitsController, KioskVisitsController, VisitAnswerLinkController],
  providers: [VisitsService, VisitFollowUpScheduler],
  exports: [VisitsService],
})
export class VisitsModule {}
