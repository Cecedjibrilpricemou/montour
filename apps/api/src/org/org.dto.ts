import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDefined,
  IsEmail,
  IsIn,
  IsInt,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Sector } from '@qms/shared';
import { UserDto } from '../auth/auth.dto.js';

export class AgencyInputDto {
  @ApiProperty({ example: 'KALOUM', description: 'Code court, unique chez ce client' })
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  agencyCode: string;

  @ApiProperty({ example: 'Agence de Kaloum' })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  agencyName: string;

  @ApiProperty({
    example: 5,
    minimum: 1,
    maximum: 50,
    description: 'Jusqu’à 50 guichets par agence (slide 14)',
  })
  @IsInt()
  @Min(1)
  @Max(50)
  counterCount: number;
}

export class AdminAccountDto {
  @ApiProperty({ example: 'admin@banque.gn' })
  @IsEmail()
  @MaxLength(254)
  email: string;

  @ApiProperty({ example: 'Mariama Diallo' })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  fullName: string;

  @ApiProperty({ minLength: 8, description: 'À communiquer au client ; il pourra le changer' })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password: string;
}

export class ProvisionDto extends AgencyInputDto {
  @ApiProperty({ example: 'Banque Exemple de Guinée' })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  organizationName: string;

  @ApiProperty({
    enum: ['BANK', 'HOSPITAL', 'CLINIC'],
    description: 'Secteur : détermine le modèle de services et de règles',
  })
  @IsIn(Object.values(Sector))
  sector: Sector;

  @ApiProperty({ type: AdminAccountDto, description: 'Premier administrateur du client (toutes ses agences)' })
  @IsDefined({ message: 'admin : le premier administrateur du client est requis' })
  @ValidateNested()
  @Type(() => AdminAccountDto)
  admin: AdminAccountDto;
}

class ClientAgencyDto {
  @ApiProperty() id: string;
  @ApiProperty() code: string;
  @ApiProperty() name: string;
  @ApiProperty({ description: 'Nombre de guichets' }) counters: number;
}

export class ClientDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
  @ApiProperty({ enum: ['BANK', 'HOSPITAL', 'CLINIC'] }) sector: string;
  @ApiProperty() createdAt: Date;
  @ApiProperty({ type: [ClientAgencyDto] }) agencies: ClientAgencyDto[];
  @ApiProperty({ description: 'Administrateurs actifs du client' }) admins: number;
}

class CreatedAgencyDto {
  @ApiProperty() id: string;
  @ApiProperty() organizationId: string;
  @ApiProperty() code: string;
  @ApiProperty() name: string;
}

export class ProvisionedDto {
  @ApiProperty({ type: Object, description: 'Client créé' }) organization: Record<string, unknown>;
  @ApiProperty({ type: CreatedAgencyDto }) agency: CreatedAgencyDto;
  @ApiProperty({ type: [Object] }) services: unknown[];
  @ApiProperty({ type: [Object] }) counters: unknown[];
  @ApiProperty({ type: UserDto, nullable: true }) admin: UserDto | null;
}

export class AgencyCreatedDto {
  @ApiProperty({ type: CreatedAgencyDto }) agency: CreatedAgencyDto;
  @ApiProperty({ type: [Object] }) services: unknown[];
  @ApiProperty({ type: [Object] }) counters: unknown[];
}
