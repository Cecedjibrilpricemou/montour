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
  // Pas de mot de passe : le serveur le génère et l'envoie par e-mail à l'administrateur du client.
}

/** Nouveau client : le compte (banque, hôpital…) et son administrateur ; il crée ensuite ses agences. */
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

  @ApiProperty({ type: AdminAccountDto, description: 'Premier administrateur du client (toutes ses agences)' })
  @IsDefined({ message: 'admin : le premier administrateur du client est requis' })
  @ValidateNested()
  @Type(() => AdminAccountDto)
  admin: AdminAccountDto;
  // Les pièces du dossier arrivent comme fichiers du formulaire multipart, un champ par code.
}

export class ClientDocumentDto {
  @ApiProperty({ example: 'RCCM', description: 'Code de la pièce (liste du secteur, voir docs/api.md)' }) code: string;
  @ApiProperty({ example: 'rccm-2026.pdf' }) filename: string;
  @ApiProperty({ enum: ['application/pdf', 'image/jpeg', 'image/png'], description: 'Format reconnu au contenu du fichier' })
  mime: string;
  @ApiProperty({ example: 284311, description: 'Taille en octets (5 Mo au plus)' }) size: number;
  @ApiProperty() uploadedAt: Date;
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
  @ApiProperty({ type: [ClientDocumentDto], description: 'Pièces du dossier déposées (sans leur contenu)' }) documents: ClientDocumentDto[];
}

class CreatedAgencyDto {
  @ApiProperty() id: string;
  @ApiProperty() organizationId: string;
  @ApiProperty() code: string;
  @ApiProperty() name: string;
}

export class ProvisionedDto {
  @ApiProperty({ type: Object, description: 'Client créé' }) organization: Record<string, unknown>;
  @ApiProperty({ type: UserDto }) admin: UserDto;
  @ApiProperty({ type: [ClientDocumentDto], description: 'Pièces du dossier déposées' }) documents: ClientDocumentDto[];
  @ApiProperty({ description: 'Adresse à laquelle le lien de connexion et le mot de passe ont été envoyés' })
  accessSentTo: string;
}

export class AgencyCreatedDto {
  @ApiProperty({ type: CreatedAgencyDto }) agency: CreatedAgencyDto;
  @ApiProperty({ type: [Object] }) services: unknown[];
  @ApiProperty({ type: [Object] }) counters: unknown[];
}
