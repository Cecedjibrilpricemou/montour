import { Module } from '@nestjs/common';
import { AdminModule } from '../admin/admin.module.js';
import { ProfileController } from './profile.controller.js';
import { ProfileService } from './profile.service.js';

@Module({ imports: [AdminModule], controllers: [ProfileController], providers: [ProfileService] })
export class ProfileModule {}
