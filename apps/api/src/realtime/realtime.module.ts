import { Module } from '@nestjs/common';
import { QueueModule } from '../queue/queue.module.js';
import { RealtimeGateway } from './realtime.gateway.js';

@Module({
  imports: [QueueModule],
  providers: [RealtimeGateway],
})
export class RealtimeModule {}
