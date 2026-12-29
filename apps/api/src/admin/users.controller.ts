import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AccessService } from '../auth/access.service.js';
import { CurrentUser, Roles } from '../auth/decorators.js';
import type { AuthUser } from '../auth/auth.types.js';
import { UsersService } from '../auth/users.service.js';
import { UserDto } from '../auth/auth.dto.js';
import { AuditService } from '../audit/audit.service.js';
import { CreateUserDto, ResetPasswordDto, UpdateUserDto } from './admin.dto.js';

@ApiTags('Administration')
@ApiBearerAuth()
@Roles('ADMIN')
@Controller('users')
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Utilisateurs de son organisation' })
  @ApiOkResponse({ type: [UserDto] })
  list(@CurrentUser() u: AuthUser) {
    return this.users.listByOrganization(
      u.roles.includes('SUPER_ADMIN') ? null : u.organizationId,
    );
  }

  @Post()
  @ApiOperation({ summary: 'Créer un compte (agent, chef d’agence, accueil…)' })
  @ApiCreatedResponse({ type: UserDto })
  async create(@Body() dto: CreateUserDto, @CurrentUser() u: AuthUser) {
    this.assertAssignable(u, dto.roles);
    const isSuper = u.roles.includes('SUPER_ADMIN');
    let organizationId = isSuper
      ? (dto.organizationId ?? null)
      : u.organizationId;
    if (dto.agencyId) {
      const agency = await this.access.manageAgency(u, dto.agencyId);
      organizationId = agency.organizationId;
    }
    this.access.assertOrganization(u, organizationId);

    const created = await this.users.create({
      email: dto.email,
      fullName: dto.fullName,
      password: dto.password,
      roles: dto.roles,
      organizationId,
      agencyId: dto.agencyId ?? null,
    });
    await this.audit.log(u, {
      organizationId,
      action: 'user.create',
      entity: 'user',
      entityId: created.id,
      data: {
        email: created.email,
        roles: created.roles,
        agencyId: created.agencyId,
      },
    });
    return created;
  }

  @Patch(':userId')
  @ApiOperation({
    summary: 'Modifier un compte (nom, rôles, agence, activation)',
  })
  @ApiOkResponse({ type: UserDto })
  async update(
    @Param('userId', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserDto,
    @CurrentUser() u: AuthUser,
  ) {
    const target = await this.access.manageUser(u, id);
    if (dto.roles) this.assertAssignable(u, dto.roles);
    if (dto.agencyId) {
      const agency = await this.access.manageAgency(u, dto.agencyId);
      if (agency.organizationId !== target.organizationId)
        throw new ForbiddenException('Agence d’une autre organisation');
    }
    if (id === u.sub && dto.active === false)
      throw new ForbiddenException(
        'Vous ne pouvez pas désactiver votre propre compte',
      );

    const updated = await this.users.update(id, dto);
    await this.audit.log(u, {
      organizationId: target.organizationId,
      action: 'user.update',
      entity: 'user',
      entityId: id,
      data: { ...dto },
    });
    return updated;
  }

  @Post(':userId/reset-password')
  @ApiOperation({ summary: 'Définir un nouveau mot de passe' })
  @ApiCreatedResponse({ description: 'Mot de passe modifié' })
  async resetPassword(
    @Param('userId', ParseUUIDPipe) id: string,
    @Body() dto: ResetPasswordDto,
    @CurrentUser() u: AuthUser,
  ) {
    const target = await this.access.manageUser(u, id);
    await this.users.setPassword(id, dto.password);
    await this.audit.log(u, {
      organizationId: target.organizationId,
      action: 'user.reset-password',
      entity: 'user',
      entityId: id,
    });
    return { ok: true };
  }

  private assertAssignable(u: AuthUser, roles: string[]) {
    if (roles.includes('SUPER_ADMIN') && !u.roles.includes('SUPER_ADMIN')) {
      throw new ForbiddenException(
        'Seul un super-administrateur peut attribuer ce rôle',
      );
    }
  }
}
