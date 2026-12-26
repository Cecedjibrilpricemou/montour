import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, MinLength } from 'class-validator';

export class LoginDto {
  @ApiProperty({ example: 'agent1@banque.gn' })
  @IsEmail()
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
