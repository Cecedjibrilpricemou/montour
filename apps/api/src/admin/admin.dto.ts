import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEmail,
  IsHexColor,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { Role } from '@qms/shared';

const ROLES = Object.values(Role);

export class CreateUserDto {
  @ApiProperty({ example: 'agent3@banque.gn' })
  @IsEmail()
  email: string;

  @ApiProperty({ example: 'Mariama Diallo' })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  fullName: string;

  @ApiProperty({ minLength: 8 })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password: string;

  @ApiProperty({ enum: ROLES, isArray: true, example: ['AGENT'] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsIn(ROLES, { each: true })
  roles: Role[];

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Agence de rattachement ; absent pour un compte de niveau organisation',
  })
  @IsOptional()
  @IsUUID()
  agencyId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Réservé au super-administrateur',
  })
  @IsOptional()
  @IsUUID()
  organizationId?: string;
}

export class UpdateUserDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  fullName?: string;

  @ApiPropertyOptional({ enum: ROLES, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsIn(ROLES, { each: true })
  roles?: Role[];

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID()
  agencyId?: string | null;

  @ApiPropertyOptional({
    description: 'false : le compte ne peut plus se connecter',
  })
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class ResetPasswordDto {
  @ApiProperty({ minLength: 8 })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password: string;
}

export class UpdateServiceDto {
  @ApiPropertyOptional({
    example: { fr: 'Caisse', sus: '…' },
    description: 'Libellés par langue ; fr obligatoire',
  })
  @IsOptional()
  @IsObject()
  name?: Record<string, string>;

  @ApiPropertyOptional({ example: 'cash' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  icon?: string;

  @ApiPropertyOptional({ example: '#1f6feb' })
  @IsOptional()
  @IsHexColor()
  color?: string;

  @ApiPropertyOptional({ example: 5 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(480)
  avgServiceMinutes?: number;

  @ApiPropertyOptional({ nullable: true, description: 'null : illimité' })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsInt()
  @Min(1)
  dailyQuota?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

export class CounterServicesDto {
  @ApiProperty({
    type: [String],
    format: 'uuid',
    description: 'Services traités par ce guichet',
  })
  @IsArray()
  @ArrayUnique()
  @IsUUID('all', { each: true })
  serviceIds: string[];
}

export class CreateRejectReasonDto {
  @ApiProperty({ example: 'Système bancaire indisponible' })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  label: string;
}

export class UpdateAgencyDto {
  @ApiPropertyOptional({ example: 'Agence de Kaloum' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({
    description:
      'true : borne et affichages réservés aux équipements enregistrés',
  })
  @IsOptional()
  @IsBoolean()
  kioskLocked?: boolean;

  @ApiPropertyOptional({
    enum: ['NONE', 'NAME', 'NAME_PHOTO'],
    description: "Écran de guichet : rien, le nom (« Mariama D. »), ou le nom et la photo de l'agent présent",
  })
  @IsOptional()
  @IsIn(['NONE', 'NAME', 'NAME_PHOTO'])
  counterAgentDisplay?: 'NONE' | 'NAME' | 'NAME_PHOTO';
}

export class PhotoDto {
  @ApiProperty({ description: 'Data URL JPEG, PNG ou WebP, 300 Ko au plus (recadrée carrée par l’application)', example: 'data:image/jpeg;base64,/9j/4AAQ…' })
  @IsString()
  @MaxLength(1_000_000)
  image: string;
}
