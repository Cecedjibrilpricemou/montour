import { Module } from '@nestjs/common';
import { CounterService } from './counter.service.js';
import { QueueEvents } from './queue-events.js';
import { QueueService } from './queue.service.js';

@Module({
  providers: [QueueEvents, QueueService, CounterService],
  exports: [QueueEvents, QueueService, CounterService],
})
export class QueueModule {}
