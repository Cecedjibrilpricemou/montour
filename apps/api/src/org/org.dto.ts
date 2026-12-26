import { ApiProperty } from '@nestjs/swagger';
import {
  IsIn,
  IsInt,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Sector } from '@qms/shared';

export class ProvisionDto {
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

  @ApiProperty({ example: 'KALOUM' })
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
