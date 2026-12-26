import { Module } from '@nestjs/common';
import { PhotosService } from './photos.service.js';
import { SettingsController } from './settings.controller.js';
import { UsersController } from './users.controller.js';

@Module({ controllers: [UsersController, SettingsController], providers: [PhotosService], exports: [PhotosService] })
export class AdminModule {}
