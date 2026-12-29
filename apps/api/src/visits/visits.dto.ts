import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Length, MaxLength } from 'class-validator';
import { EmailAddress, GuineaPhone, PersonName } from '../contact-rules.js';
import { VISIT_ANSWERS, VISIT_STATUSES, type VisitAnswer, type VisitKind, type VisitStatus } from '@qms/shared';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** Ce que le visiteur donne : nom, téléphone, motif (slides 7 et 8). */
class VisitorFields {
  @ApiProperty({ example: 'Alpha Bah', description: 'Prénom et nom, 2 lettres au moins chacun' })
  @PersonName('du visiteur')
  visitorName: string;

  @ApiProperty({ example: '625-45-33-44', description: 'Numéro guinéen, avec ou sans +224 ; enregistré « +224 625-45-33-44 »' })
  @GuineaPhone('Indiquez le téléphone du visiteur : un numéro guinéen à 9 chiffres, par exemple 625-45-33-44 (+224 est ajouté automatiquement).')
  visitorPhone: string;

  @ApiProperty({ example: 'Signature du contrat' })
  @Transform(trim)
  @IsString()
  @Length(2, 200, { message: 'Indiquez le motif de la visite (2 à 200 caractères).' })
  purpose: string;
}

export class CreateVisitDto extends VisitorFields {
  @ApiProperty({ format: 'uuid', description: 'Agence où le visiteur viendra' })
  @IsUUID()
  agencyId: string;

  @ApiProperty({ example: 'alpha@exemple.gn', description: 'Obligatoire : la carte (code et QR code) lui est envoyée par e-mail' })
  @EmailAddress('Indiquez l’e-mail du visiteur (adresse valide) : sa carte de rendez-vous lui est envoyée par e-mail.')
  visitorEmail: string;

  @ApiProperty({ example: '2026-12-29T10:30:00.000Z', description: 'Date et heure du rendez-vous' })
  @IsISO8601({}, { message: 'Indiquez la date et l’heure du rendez-vous.' })
  scheduledAt: string;
}

export class WalkInDto extends VisitorFields {
  @ApiProperty({ format: 'uuid', description: 'Personne demandée' })
  @IsUUID('all', { message: 'Choisissez la personne à rencontrer.' })
  hostUserId: string;
}

export class CheckInDto {
  @ApiProperty({ example: 'K7MP-2QXA', description: 'Code de la carte, lu par le lecteur QR ou saisi' })
  @IsString()
  @MaxLength(32)
  code: string;
}

export class AnswerVisitDto {
  @ApiProperty({ enum: VISIT_ANSWERS })
  @IsIn(VISIT_ANSWERS as unknown as string[], { message: 'Réponse attendue : recevoir, patienter ou refuser.' })
  answer: VisitAnswer;

  @ApiPropertyOptional({ enum: [10, 20, 30], description: 'Pour « patienter »' })
  @IsOptional()
  @IsInt()
  waitMinutes?: number;

  @ApiPropertyOptional({ description: 'Motif, obligatoire pour « refuser » ; transmis par l’accueil' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(300)
  comment?: string;
}

export class VisitDto {
  @ApiProperty({ format: 'uuid' }) id: string;
  @ApiProperty({ enum: ['INVITED', 'WALK_IN'] }) kind: VisitKind;
  @ApiProperty({ enum: VISIT_STATUSES }) status: VisitStatus;
  @ApiProperty() visitorName: string;
  @ApiProperty() visitorPhone: string;
  @ApiPropertyOptional({ nullable: true }) visitorEmail: string | null;
  @ApiProperty() purpose: string;
  @ApiPropertyOptional({ nullable: true }) scheduledAt: Date | null;
  @ApiProperty() visitDay: string;
  @ApiProperty({ format: 'uuid' }) agencyId: string;
  @ApiProperty() agencyName: string;
  @ApiProperty({ format: 'uuid' }) hostUserId: string;
  @ApiProperty() hostName: string;
  @ApiPropertyOptional({ nullable: true }) arrivedAt: Date | null;
  @ApiPropertyOptional({ nullable: true }) waitUntil: Date | null;
  @ApiPropertyOptional({ nullable: true }) answeredAt: Date | null;
  @ApiPropertyOptional({ nullable: true }) answerComment: string | null;
  @ApiPropertyOptional({ nullable: true, description: 'L’hôte n’a pas répondu : l’accueil a été prévenu' }) escalatedAt: Date | null;
  @ApiPropertyOptional({ nullable: true }) leftAt: Date | null;
}

/** Rendez-vous créé : la carte est partie par e-mail ; l'hôte ne voit pas le code. */
export class InvitedVisitDto extends VisitDto {
  @ApiProperty({ example: 'alpha@exemple.gn', description: 'Adresse à laquelle la carte a été envoyée' }) cardSentTo: string;
}

/** Ce que voit le visiteur à la borne : jamais le téléphone ni le motif. */
export class KioskVisitDto {
  @ApiProperty() visitorName: string;
  @ApiProperty() hostName: string;
  @ApiProperty({ enum: VISIT_STATUSES }) status: VisitStatus;
}

/** Page de réponse ouverte depuis l'e-mail de l'hôte : sans le téléphone du visiteur. */
export class VisitAnswerPageDto {
  @ApiProperty() visitorName: string;
  @ApiProperty() purpose: string;
  @ApiProperty({ enum: ['INVITED', 'WALK_IN'] }) kind: VisitKind;
  @ApiProperty({ enum: VISIT_STATUSES }) status: VisitStatus;
  @ApiProperty() hostName: string;
  @ApiProperty({ enum: ['fr', 'en'], description: 'Langue de l’interface choisie par l’hôte' }) language: string;
  @ApiProperty({ format: 'uuid', description: 'Agence : couleurs du client sur la page' }) agencyId: string;
  @ApiProperty() agencyName: string;
  @ApiPropertyOptional({ nullable: true, description: 'Heure prévue (rendez-vous) ; null sans rendez-vous' }) scheduledAt: Date | null;
  @ApiPropertyOptional({ nullable: true }) arrivedAt: Date | null;
  @ApiPropertyOptional({ nullable: true }) waitUntil: Date | null;
  @ApiPropertyOptional({ nullable: true }) answerComment: string | null;
}

export class HostDto {
  @ApiProperty({ format: 'uuid' }) id: string;
  @ApiProperty() fullName: string;
}

export class NotificationDto {
  @ApiProperty({ format: 'uuid' }) id: string;
  @ApiProperty() kind: string;
  @ApiProperty() title: string;
  @ApiProperty() body: string;
  @ApiPropertyOptional({ format: 'uuid', nullable: true }) visitId: string | null;
  @ApiProperty() createdAt: Date;
  @ApiPropertyOptional({ nullable: true }) readAt: Date | null;
}
