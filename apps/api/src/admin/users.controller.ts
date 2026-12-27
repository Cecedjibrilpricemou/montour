import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  ApiBadGatewayResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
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
import { ChangeEmailDto, CreateUserDto, PhotoDto, UpdateUserDto } from './admin.dto.js';
import { AccountAccessService } from '../auth/account-access.service.js';
import { PhotosService } from './photos.service.js';

@ApiTags('Administration')
@ApiCookieAuth()
@Roles('ADMIN')
@Controller('users')
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly photos: PhotosService,
    private readonly accounts: AccountAccessService,
  ) {}

  // ── Photo (écran de guichet) ──

  @Put('me/photo')
  @HttpCode(204)
  @Roles('AGENT', 'RECEPTION', 'SUPERVISOR', 'ADMIN', 'AUDITOR')
  @ApiOperation({ summary: 'Ma photo (écran de guichet, si l’agence l’affiche)' })
  @ApiNoContentResponse({ description: 'Photo enregistrée' })
  async setMyPhoto(@Body() dto: PhotoDto, @CurrentUser() u: AuthUser) {
    await this.photos.set(u.sub, dto.image);
  }

  @Delete('me/photo')
  @HttpCode(204)
  @Roles('AGENT', 'RECEPTION', 'SUPERVISOR', 'ADMIN', 'AUDITOR')
  @ApiOperation({ summary: 'Retirer ma photo' })
  async removeMyPhoto(@CurrentUser() u: AuthUser) {
    await this.photos.remove(u.sub);
  }

  @Put(':userId/photo')
  @HttpCode(204)
  @ApiOperation({ summary: 'Photo d’un agent (écran de guichet)' })
  @ApiNoContentResponse({ description: 'Photo enregistrée' })
  async setPhoto(@Param('userId', ParseUUIDPipe) id: string, @Body() dto: PhotoDto, @CurrentUser() u: AuthUser) {
    const target = await this.access.manageUser(u, id);
    await this.photos.set(id, dto.image);
    await this.audit.log(u, { organizationId: target.organizationId, action: 'user.photo.update', entity: 'user', entityId: id });
  }

  @Delete(':userId/photo')
  @HttpCode(204)
  @ApiOperation({ summary: 'Retirer la photo d’un agent' })
  async removePhoto(@Param('userId', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    const target = await this.access.manageUser(u, id);
    await this.photos.remove(id);
    await this.audit.log(u, { organizationId: target.organizationId, action: 'user.photo.delete', entity: 'user', entityId: id });
  }

  @Get()
  @ApiOperation({ summary: 'Utilisateurs de son organisation' })
  @ApiOkResponse({ type: [UserDto] })
  list(@CurrentUser() u: AuthUser) {
    return this.users.listByOrganization(
      u.roles.includes('SUPER_ADMIN') ? null : u.organizationId,
    );
  }

  @Post()
  @ApiOperation({
    summary: 'Créer un compte (agent, chef d’agence, accueil…)',
    description:
      'Le mot de passe est généré par le serveur et envoyé au titulaire avec le lien de connexion ; ' +
      'il ne figure pas dans la réponse. Si l’e-mail ne part pas, le compte n’est pas créé (502).',
  })
  @ApiCreatedResponse({ type: UserDto, description: 'Compte créé ; `accessSentTo` : adresse qui a reçu l’accès' })
  @ApiBadGatewayResponse({ description: 'E-mail impossible à envoyer : rien n’a été créé' })
  async create(@Body() dto: CreateUserDto, @CurrentUser() u: AuthUser, @Req() req: Request) {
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

    const created = await this.accounts.createUser(
      {
        email: dto.email,
        fullName: dto.fullName,
        roles: dto.roles,
        organizationId,
        agencyId: dto.agencyId ?? null,
      },
      this.accounts.loginUrl(req),
    );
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
    return { ...created, accessSentTo: created.email };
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
  @ApiOperation({
    summary: 'Envoyer un nouveau mot de passe au titulaire',
    description:
      'Le serveur génère un mot de passe et l’envoie par e-mail avec le lien de connexion, puis ' +
      'l’enregistre : l’ancien ne fonctionne plus et les sessions du compte sont fermées. Aucun corps.',
  })
  @ApiCreatedResponse({ description: '`{ ok: true, accessSentTo }`' })
  @ApiBadGatewayResponse({ description: 'E-mail impossible à envoyer : mot de passe inchangé' })
  async resetPassword(
    @Param('userId', ParseUUIDPipe) id: string,
    @Body() body: Record<string, never>,
    @CurrentUser() u: AuthUser,
    @Req() req: Request,
  ) {
    const target = await this.access.manageUser(u, id);
    if (body && Object.keys(body).length)
      throw new BadRequestException('Aucun mot de passe à fournir : le serveur l’envoie par e-mail au titulaire');
    await this.accounts.resetPassword(target, this.accounts.loginUrl(req));
    await this.audit.log(u, {
      organizationId: target.organizationId,
      action: 'user.reset-password',
      entity: 'user',
      entityId: id,
    });
    return { ok: true, accessSentTo: target.email };
  }

  @Post(':userId/email')
  @ApiOperation({
    summary: 'Corriger l’adresse e-mail d’un compte',
    description:
      'Le serveur génère un nouveau mot de passe et l’envoie à la nouvelle adresse avec le lien de connexion, ' +
      'puis enregistre l’adresse : l’ancienne ne permet plus de se connecter et les sessions du compte sont ' +
      'fermées. Rien n’est envoyé à l’ancienne adresse. Pas pour son propre compte.',
  })
  @ApiCreatedResponse({ type: UserDto, description: 'Compte mis à jour ; `accessSentTo` : la nouvelle adresse' })
  @ApiBadGatewayResponse({ description: 'E-mail impossible à envoyer : adresse et mot de passe inchangés' })
  async changeEmail(
    @Param('userId', ParseUUIDPipe) id: string,
    @Body() dto: ChangeEmailDto,
    @CurrentUser() u: AuthUser,
    @Req() req: Request,
  ) {
    if (id === u.sub)
      throw new ForbiddenException('Vous ne pouvez pas corriger votre propre adresse ici : demandez-le à un autre administrateur.');
    const target = await this.access.manageUser(u, id);
    const updated = await this.accounts.changeEmail(target, dto.email, this.accounts.loginUrl(req));
    await this.audit.log(u, {
      organizationId: target.organizationId,
      action: 'user.email',
      entity: 'user',
      entityId: id,
      data: { from: target.email, to: updated.email },
    });
    return { ...updated, accessSentTo: updated.email };
  }

  private assertAssignable(u: AuthUser, roles: string[]) {
    if (roles.includes('SUPER_ADMIN') && !u.roles.includes('SUPER_ADMIN')) {
      throw new ForbiddenException(
        'Seul un super-administrateur peut attribuer ce rôle',
      );
    }
  }
}
