import { Global, Module } from '@nestjs/common';
import { SectorsController } from './sectors.controller.js';
import { SectorsService } from './sectors.service.js';

@Global()
@Module({ controllers: [SectorsController], providers: [SectorsService], exports: [SectorsService] })
export class SectorsModule {}
