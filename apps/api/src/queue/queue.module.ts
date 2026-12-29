import { Module } from '@nestjs/common';
import { AgentController } from './agent.controller.js';
import { CounterService } from './counter.service.js';
import { KioskController } from './kiosk.controller.js';
import { OfferExpiryScheduler } from './offer-expiry.scheduler.js';
import { QueueEvents } from './queue-events.js';
import { QueueService } from './queue.service.js';
import { SupervisionController } from './supervision.controller.js';

@Module({
  controllers: [KioskController, AgentController, SupervisionController],
  providers: [QueueEvents, QueueService, CounterService, OfferExpiryScheduler],
  exports: [QueueEvents, QueueService, CounterService],
})
export class QueueModule {}
