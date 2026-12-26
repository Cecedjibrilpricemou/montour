import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiTags,
} from '@nestjs/swagger';
import { sql } from 'drizzle-orm';
import { Public } from '../auth/decorators.js';
import { InjectDb, type Db } from '../db/db.module.js';

class HealthDto {
  @ApiProperty({ example: 'ok' }) status: string;
  @ApiProperty({ example: 'up' }) database: string;
  @ApiProperty({ enum: ['agency', 'cloud'] }) mode: string;
  @ApiProperty() time: Date;
}

@ApiTags('Santé')
@Public()
@Controller('health')
export class HealthController {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly config: ConfigService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'État du serveur (supervision, onduleur, redémarrage)',
  })
  @ApiOkResponse({ type: HealthDto })
  async check() {
    try {
      await this.db.execute(sql`select 1`);
    } catch {
      throw new ServiceUnavailableException({
        status: 'error',
        database: 'down',
      });
    }
    return {
      status: 'ok',
      database: 'up',
      mode: this.config.get('APP_MODE'),
      time: new Date(),
    };
  }
}
