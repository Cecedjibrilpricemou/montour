import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { DeviceType, type DeviceState } from '@qms/shared';

export class RegisterDeviceDto {
  @ApiProperty({ enum: Object.values(DeviceType) })
  @IsIn(Object.values(DeviceType))
  type: DeviceType;

  @ApiProperty({ example: 'Borne entrée principale' })
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name: string;
}

export class HeartbeatDto {
  @ApiPropertyOptional({
    example: {
      printer: { paper: 'OK', jam: false, coverOpen: false, online: true },
      appVersion: '0.1.0',
    },
    description: 'État de l’équipement ; `printer` pour les bornes',
  })
  @IsOptional()
  @IsObject()
  state?: DeviceState;
}

export class DeviceDto {
  @ApiProperty({ format: 'uuid' }) id: string;
  @ApiProperty({ format: 'uuid' }) agencyId: string;
  @ApiProperty({ enum: Object.values(DeviceType) }) type: string;
  @ApiProperty() name: string;
  @ApiProperty({ nullable: true }) lastSeenAt: Date | null;
  @ApiProperty({ nullable: true, type: Object }) state: Record<
    string,
    unknown
  > | null;
  @ApiProperty({ description: 'Signe de vie reçu depuis moins de 60 s' })
  online: boolean;
  @ApiProperty({ isArray: true, example: ['PAPER_OUT'] }) problems: string[];
}

export class RegisteredDeviceDto {
  @ApiProperty({ type: DeviceDto }) device: DeviceDto;
  @ApiProperty({
    description:
      "Jeton d'appairage, affiché une seule fois : à saisir dans l'équipement",
  })
  token: string;
}
