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

export class LoginResponseDto {
  @ApiProperty({
    description: 'Jeton à envoyer dans `Authorization: Bearer …`',
  })
  accessToken: string;

  @ApiProperty({ type: UserDto })
  user: UserDto;
}
