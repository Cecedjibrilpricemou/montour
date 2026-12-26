import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AccessService } from '../auth/access.service.js';
import { CurrentUser, Public, Roles } from '../auth/decorators.js';
import type { AuthUser } from '../auth/auth.types.js';
import { AuditService } from '../audit/audit.service.js';
import { DevicesService } from './devices.service.js';
import {
  DeviceDto,
  HeartbeatDto,
  RegisterDeviceDto,
  RegisteredDeviceDto,
} from './devices.dto.js';
import { DEVICE_TOKEN_HEADER } from './kiosk-access.guard.js';

@ApiTags('Équipements')
@Controller()
export class DevicesController {
  constructor(
    private readonly devices: DevicesService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  @Post('agencies/:agencyId/devices')
  @ApiBearerAuth()
  @Roles('ADMIN')
  @ApiOperation({
    summary: 'Enregistrer un équipement et obtenir son jeton d’appairage',
  })
  @ApiCreatedResponse({ type: RegisteredDeviceDto })
  async register(
    @Param('agencyId', ParseUUIDPipe) agencyId: string,
    @Body() dto: RegisterDeviceDto,
    @CurrentUser() u: AuthUser,
  ) {
    const agency = await this.access.manageAgency(u, agencyId);
    const res = await this.devices.register(agencyId, dto.type, dto.name);
    await this.audit.log(u, {
      organizationId: agency.organizationId,
      action: 'device.register',
      entity: 'device',
      entityId: res.device.id,
      data: { type: dto.type, name: dto.name, agencyId },
    });
    return res;
  }

  @Get('agencies/:agencyId/devices')
  @ApiBearerAuth()
  @Roles('ADMIN', 'SUPERVISOR')
  @ApiOperation({
    summary: 'Équipements de l’agence : en ligne, état, problèmes',
  })
  @ApiOkResponse({ type: [DeviceDto] })
  async list(
    @Param('agencyId', ParseUUIDPipe) agencyId: string,
    @CurrentUser() u: AuthUser,
  ) {
    await this.access.assertAgency(u, agencyId);
    return this.devices.list(agencyId);
  }

  @Delete('devices/:deviceId')
  @ApiBearerAuth()
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Retirer un équipement : son jeton est invalidé' })
  async remove(
    @Param('deviceId', ParseUUIDPipe) id: string,
    @CurrentUser() u: AuthUser,
  ) {
    const device = await this.devices.findById(id);
    const agency = await this.access.manageAgency(u, device.agencyId);
    await this.devices.remove(id);
    await this.audit.log(u, {
      organizationId: agency.organizationId,
      action: 'device.remove',
      entity: 'device',
      entityId: id,
      data: { name: device.name },
    });
    return { ok: true };
  }

  @Public()
  @Post('devices/heartbeat')
  @ApiHeader({
    name: DEVICE_TOKEN_HEADER,
    required: true,
    description: "Jeton d'appairage de l'équipement",
  })
  @ApiOperation({
    summary: 'Signe de vie d’un équipement (toutes les 15 s) avec son état',
  })
  heartbeat(
    @Headers(DEVICE_TOKEN_HEADER) token: string | undefined,
    @Body() dto: HeartbeatDto,
  ) {
    return this.devices.heartbeat(token, dto.state ?? {});
  }
}
