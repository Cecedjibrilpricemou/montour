import { ApiProperty } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsDefined,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { UserDto } from '../auth/auth.dto.js';
import { EmailAddress, PersonName } from '../contact-rules.js';

const HEX = /^#[0-9a-f]{6}$/;
const lower = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);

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
  @EmailAddress()
  email: string;

  @ApiProperty({ example: 'Mariama Diallo', description: 'Prénom et nom, 2 lettres au moins chacun' })
  @PersonName()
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
    example: 'BANK',
    description: 'Code d’un secteur actif (GET /api/sectors) : détermine les services, les règles et les pièces du dossier',
  })
  @IsString({ message: 'Choisissez le secteur d’activité du client' })
  @MaxLength(24, { message: 'Ce secteur d’activité n’est pas proposé' })
  sector: string;

  @ApiProperty({ required: false, example: '#c8102e', description: 'Couleur principale de la charte du client : habille ses interfaces' })
  @IsOptional()
  @Transform(lower)
  @Matches(HEX, { message: 'La couleur principale doit être au format #RRGGBB (exemple : #C8102E)' })
  brandColor?: string;

  @ApiProperty({ required: false, example: '#ffffff', description: 'Couleur secondaire (accent), facultative' })
  @IsOptional()
  @Transform(lower)
  @Matches(HEX, { message: 'La couleur secondaire doit être au format #RRGGBB (exemple : #FFFFFF)' })
  accentColor?: string;

  @ApiProperty({ type: AdminAccountDto, description: 'Premier administrateur du client (toutes ses agences)' })
  @IsDefined({ message: 'Le premier administrateur du client est requis' })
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
  @ApiProperty({ example: 'BANK', description: 'Code du secteur' }) sector: string;
  @ApiProperty({ nullable: true, type: String, example: '#c8102e' }) brandColor: string | null;
  @ApiProperty({ nullable: true, type: String, example: '#ffffff' }) accentColor: string | null;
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

/** Couleurs du client ; `null` (ou absente) : celles de la plateforme. */
export class BrandDto {
  @ApiProperty({ nullable: true, type: String, example: '#004b87' })
  @IsOptional()
  @Transform(lower)
  @Matches(HEX, { message: 'La couleur principale doit être au format #RRGGBB (exemple : #C8102E)' })
  brandColor?: string | null;

  @ApiProperty({ nullable: true, type: String, example: '#ffc72c' })
  @IsOptional()
  @Transform(lower)
  @Matches(HEX, { message: 'La couleur secondaire doit être au format #RRGGBB (exemple : #FFFFFF)' })
  accentColor?: string | null;
}
