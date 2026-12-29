import { Module } from '@nestjs/common';
import { SettingsController } from './settings.controller.js';
import { UsersController } from './users.controller.js';

@Module({ controllers: [UsersController, SettingsController] })
export class AdminModule {}
