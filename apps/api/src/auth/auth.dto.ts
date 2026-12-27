import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, Length, Matches, MinLength } from 'class-validator';
import { EmailAddress } from '../contact-rules.js';

export class LoginDto {
  @ApiProperty({ example: 'agent1@banque.gn' })
  @EmailAddress()
  email: string;

  @ApiProperty({ example: 'MotDePasse#2026', minLength: 8 })
  @IsString()
  @MinLength(8)
  password: string;
}

export class UserDto {
  @ApiProperty() id: string;
  @ApiProperty() email: string;
  @ApiProperty() fullName: string;
  @ApiProperty({ isArray: true, example: ['AGENT'] }) roles: string[];
  @ApiProperty({ nullable: true }) organizationId: string | null;
  @ApiProperty({ nullable: true }) agencyId: string | null;
  @ApiProperty() active: boolean;
}

/** La session elle-même est dans le cookie HttpOnly `qms_session`, jamais dans la réponse. */
export class LoginResponseDto {
  @ApiProperty({ type: UserDto })
  user: UserDto;
}

export class OtpChallengeDto {
  @ApiProperty({ example: true }) otpRequired: true;
  @ApiProperty({ description: 'Défi à renvoyer avec le code (inutilisable sans lui)' }) challenge: string;
  @ApiProperty({ example: 'a***1@banque.gn', description: 'Adresse masquée où le code a été envoyé' }) email: string;
  @ApiProperty() expiresAt: string;
  @ApiProperty({ example: 60 }) resendInSeconds: number;
  @ApiProperty({ example: 30, description: 'Jours sans code si le poste est retenu (0 : option indisponible)' }) trustDays: number;
}

export class OtpVerifyDto {
  @ApiProperty() @IsString() @Length(20, 200) challenge: string;
  @ApiProperty({ example: '482913' }) @Matches(/^\s*\d{6}\s*$/, { message: 'Le code comporte 6 chiffres' }) code: string;
  @ApiProperty({ required: false, description: 'Ne plus demander de code sur ce poste pendant OTP_TRUST_DAYS jours' })
  @IsOptional()
  @IsBoolean()
  trustDevice?: boolean;
}

export class OtpResendDto {
  @ApiProperty() @IsString() @Length(20, 200) challenge: string;
}

export class OtpResendResponseDto {
  @ApiProperty() expiresAt: string;
  @ApiProperty({ example: 60 }) resendInSeconds: number;
}
