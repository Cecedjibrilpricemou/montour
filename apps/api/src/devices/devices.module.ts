import { Global, Module } from '@nestjs/common';
import { QueueModule } from '../queue/queue.module.js';
import { DevicesController } from './devices.controller.js';
import { DevicesService } from './devices.service.js';
import { KioskAccessGuard } from './kiosk-access.guard.js';

@Global()
@Module({
  imports: [QueueModule],
  controllers: [DevicesController],
  providers: [DevicesService, KioskAccessGuard],
  exports: [DevicesService, KioskAccessGuard],
})
export class DevicesModule {}
