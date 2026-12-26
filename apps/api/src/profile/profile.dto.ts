import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, Length, MinLength } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** Couleurs du client de la personne connectée : habillent son espace. */
export class BrandColorsDto {
  @ApiProperty({ example: '#c8102e' }) color: string;
  @ApiProperty({ nullable: true, type: String, example: '#ffffff' }) accent: string | null;
}

export class ProfileDto {
  @ApiProperty() id: string;
  @ApiProperty() email: string;
  @ApiProperty() fullName: string;
  @ApiProperty({ isArray: true, example: ['AGENT'] }) roles: string[];
  @ApiProperty({ nullable: true }) organizationId: string | null;
  @ApiProperty({ nullable: true, example: 'Banque Démo' }) organizationName: string | null;
  @ApiProperty({ nullable: true }) agencyId: string | null;
  @ApiProperty({ nullable: true, example: 'Agence de Kaloum' }) agencyName: string | null;
  @ApiProperty({ description: 'Une photo est enregistrée (GET /api/me/photo)' }) hasPhoto: boolean;
  @ApiProperty({ nullable: true, description: 'Date de la photo (pour rafraîchir l’image)' }) photoUpdatedAt: Date | null;
  @ApiProperty() createdAt: Date;
  @ApiProperty({ type: BrandColorsDto, nullable: true, description: 'Couleurs de son client ; null : celles de la plateforme' })
  brand: BrandColorsDto | null;
}

export class UpdateProfileDto {
  @ApiProperty({ example: 'Mariama Diallo', minLength: 2, maxLength: 120 })
  @Transform(trim)
  @IsString()
  @Length(2, 120, { message: 'Le nom comporte de 2 à 120 caractères' })
  fullName: string;
}

export class ChangePasswordDto {
  @ApiProperty() @IsString() currentPassword: string;

  @ApiProperty({ minLength: 8 })
  @IsString()
  @MinLength(8, { message: 'Le nouveau mot de passe comporte 8 caractères au moins' })
  newPassword: string;
}

export class SessionDto {
  @ApiProperty({ description: 'Identifiant public (ni le secret du cookie ni son empreinte)' }) id: string;
  @ApiProperty() createdAt: Date;
  @ApiProperty() lastSeenAt: Date;
  @ApiProperty() expiresAt: Date;
  @ApiProperty({ nullable: true }) ip: string | null;
  @ApiProperty({ nullable: true, description: 'Navigateur ou appareil' }) userAgent: string | null;
  @ApiProperty({ description: 'Session de cette requête' }) current: boolean;
}

export class ClosedSessionsDto {
  @ApiProperty({ example: 2 }) closed: number;
}
