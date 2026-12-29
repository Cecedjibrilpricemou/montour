import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { SECTOR_ICONS, SECTOR_PRIORITIES, SERVICE_ICONS, type TicketPriority } from '@qms/shared';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const lower = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);
const upper = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value);
const HEX = /^#[0-9a-f]{6}$/;

export class SectorServiceDto {
  @ApiProperty({ example: 'I', description: 'Lettre du ticket : I-001' })
  @Transform(upper)
  @Matches(/^[A-Z]$/, { message: 'La lettre d’un service est une seule lettre majuscule (A à Z)' })
  prefix: string;

  @ApiProperty({ example: 'Inscription' })
  @Transform(trim)
  @IsString({ message: 'Donnez un nom à chaque service' })
  @Length(2, 60, { message: 'Le nom d’un service comporte de 2 à 60 caractères' })
  name: string;

  @ApiProperty({ enum: SERVICE_ICONS, description: 'Pictogramme affiché à la borne' })
  @IsIn(SERVICE_ICONS, { message: 'Choisissez le pictogramme de chaque service dans la liste proposée' })
  icon: string;

  @ApiProperty({ example: '#2c55b8' })
  @Transform(lower)
  @Matches(HEX, { message: 'La couleur d’un service doit être au format #RRGGBB (exemple : #2C55B8)' })
  color: string;

  @ApiProperty({ example: 10, description: 'Durée moyenne d’un passage, en minutes' })
  @Type(() => Number)
  @IsInt({ message: 'La durée moyenne d’un service est un nombre entier de minutes' })
  @Min(1, { message: 'La durée moyenne d’un service est d’au moins 1 minute' })
  @Max(240, { message: 'La durée moyenne d’un service est de 240 minutes au plus' })
  avgServiceMinutes: number;
}

export class SectorDocumentDto {
  @ApiPropertyOptional({ example: 'AUTORISATION_D_OUVERTURE', description: 'Gardé tel quel à la modification ; tiré du libellé sinon' })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z0-9_]{2,40}$/, { message: 'Le code d’une pièce est invalide : rechargez la page puis réessayez' })
  code?: string;

  @ApiProperty({ example: 'Autorisation d’ouverture' })
  @Transform(trim)
  @IsString({ message: 'Donnez un nom à chaque pièce' })
  @Length(2, 120, { message: 'Le nom d’une pièce comporte de 2 à 120 caractères' })
  label: string;

  @ApiPropertyOptional({ example: 'Délivrée par le ministère.' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(300, { message: 'La précision d’une pièce comporte 300 caractères au plus' })
  hint?: string;

  @ApiProperty({ description: 'Obligatoire pour créer le client ; sinon conseillée' })
  @IsBoolean({ message: 'Indiquez si chaque pièce est obligatoire' })
  required: boolean;
}

/** Champs communs à la création et à la modification d'un secteur. */
class SectorFieldsDto {
  @ApiProperty({ example: 'Écoles' })
  @Transform(trim)
  @IsString({ message: 'Donnez le nom du secteur au pluriel' })
  @Length(2, 40, { message: 'Le nom du secteur au pluriel comporte de 2 à 40 caractères' })
  plural: string;

  @ApiProperty({ enum: SECTOR_ICONS })
  @IsIn(SECTOR_ICONS, { message: 'Choisissez le pictogramme du secteur dans la liste proposée' })
  icon: string;

  @ApiProperty({ example: '#1b7a4b' })
  @Transform(lower)
  @Matches(HEX, { message: 'La couleur du secteur doit être au format #RRGGBB (exemple : #1B7A4B)' })
  color: string;

  @ApiProperty({ type: [SectorServiceDto], description: 'Services créés dans chaque nouvelle agence' })
  @IsArray()
  @ArrayMinSize(1, { message: 'Ajoutez au moins un service : la borne en propose au moins un' })
  @ArrayMaxSize(12, { message: 'Un secteur propose 12 services au plus' })
  @ValidateNested({ each: true })
  @Type(() => SectorServiceDto)
  services: SectorServiceDto[];

  @ApiProperty({ type: [SectorDocumentDto], description: 'Pièces du dossier demandées aux clients du secteur' })
  @IsArray()
  @ArrayMaxSize(20, { message: 'Le dossier compte 20 pièces au plus' })
  @ValidateNested({ each: true })
  @Type(() => SectorDocumentDto)
  documents: SectorDocumentDto[];

  @ApiPropertyOptional({ description: 'Le même ticket passe d’un service à l’autre (hôpital)' })
  @IsOptional()
  @IsBoolean()
  multiStepJourney?: boolean;

  @ApiPropertyOptional({ enum: SECTOR_PRIORITIES, isArray: true, description: 'Priorités proposées, en plus de « aucune priorité »' })
  @IsOptional()
  @IsArray()
  @IsIn(SECTOR_PRIORITIES, { each: true, message: 'Choisissez les priorités dans la liste proposée' })
  priorities?: TicketPriority[];
}

export class CreateSectorDto extends SectorFieldsDto {
  @ApiProperty({ example: 'École', description: 'Au singulier ; donne aussi le code du secteur (ECOLE)' })
  @Transform(trim)
  @IsString({ message: 'Donnez le nom du secteur' })
  @Length(2, 40, { message: 'Le nom du secteur comporte de 2 à 40 caractères' })
  label: string;
}

export class UpdateSectorDto {
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @Length(2, 40, { message: 'Le nom du secteur comporte de 2 à 40 caractères' }) label?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @Length(2, 40, { message: 'Le nom du secteur au pluriel comporte de 2 à 40 caractères' }) plural?: string;
  @ApiPropertyOptional({ enum: SECTOR_ICONS }) @IsOptional() @IsIn(SECTOR_ICONS, { message: 'Choisissez le pictogramme du secteur dans la liste proposée' }) icon?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(lower) @Matches(HEX, { message: 'La couleur du secteur doit être au format #RRGGBB (exemple : #1B7A4B)' }) color?: string;
  @ApiPropertyOptional({ type: [SectorServiceDto] })
  @IsOptional() @IsArray()
  @ArrayMinSize(1, { message: 'Ajoutez au moins un service : la borne en propose au moins un' })
  @ArrayMaxSize(12, { message: 'Un secteur propose 12 services au plus' })
  @ValidateNested({ each: true }) @Type(() => SectorServiceDto)
  services?: SectorServiceDto[];
  @ApiPropertyOptional({ type: [SectorDocumentDto] })
  @IsOptional() @IsArray()
  @ArrayMaxSize(20, { message: 'Le dossier compte 20 pièces au plus' })
  @ValidateNested({ each: true }) @Type(() => SectorDocumentDto)
  documents?: SectorDocumentDto[];
  @ApiPropertyOptional() @IsOptional() @IsBoolean() multiStepJourney?: boolean;
  @ApiPropertyOptional({ enum: SECTOR_PRIORITIES, isArray: true })
  @IsOptional() @IsArray() @IsIn(SECTOR_PRIORITIES, { each: true, message: 'Choisissez les priorités dans la liste proposée' })
  priorities?: TicketPriority[];
  @ApiPropertyOptional({ description: 'Proposé à la création d’un client' }) @IsOptional() @IsBoolean() active?: boolean;
}

class SectorServiceOutDto {
  @ApiProperty() prefix: string;
  @ApiProperty({ example: { fr: 'Inscription' } }) name: { fr: string };
  @ApiProperty() icon: string;
  @ApiProperty() color: string;
  @ApiProperty() avgServiceMinutes: number;
}

class SectorDocumentOutDto {
  @ApiProperty() code: string;
  @ApiProperty() label: string;
  @ApiProperty() hint: string;
  @ApiProperty() required: boolean;
}

export class SectorDto {
  @ApiProperty({ example: 'ECOLE' }) code: string;
  @ApiProperty({ example: 'École' }) label: string;
  @ApiProperty({ example: 'Écoles' }) plural: string;
  @ApiProperty({ enum: SECTOR_ICONS }) icon: string;
  @ApiProperty({ example: '#1b7a4b' }) color: string;
  @ApiProperty({ type: [SectorServiceOutDto] }) services: SectorServiceOutDto[];
  @ApiProperty({ type: [SectorDocumentOutDto] }) documents: SectorDocumentOutDto[];
  @ApiProperty() multiStepJourney: boolean;
  @ApiProperty({ isArray: true, example: ['NORMAL', 'ELDERLY'] }) priorities: string[];
  @ApiProperty({ description: 'Proposé à la création d’un client' }) active: boolean;
  @ApiProperty({ description: 'Fourni avec la plateforme : se désactive, ne se supprime pas' }) builtIn: boolean;
  @ApiProperty({ description: 'Nombre de clients du secteur' }) clients: number;
}
