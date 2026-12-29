import { BadGatewayException, BadRequestException, ConflictException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { eq } from 'drizzle-orm';
import type { Request } from 'express';
import { InjectDb, type Db } from '../db/db.module.js';
import { organizations } from '../db/schema.js';
import { accessEmail, type AccessEmailKind } from '../mail/access-email.js';
import { Mailer } from '../mail/mailer.js';
import { generatePassword } from './password.js';
import { UsersService, type CreateUserInput, type PublicUser } from './users.service.js';

type Recipient = { email: string; fullName: string };

/**
 * Accès des comptes : le serveur génère le mot de passe et l'envoie au titulaire, avec le lien
 * de connexion. Personne ne le saisit ni ne le voit ; il ne figure dans aucune réponse.
 * L'envoi passe avant l'enregistrement : si l'e-mail échoue, rien n'est créé ni changé.
 */
@Injectable()
export class AccountAccessService {
  private readonly logger = new Logger(AccountAccessService.name);

  constructor(
    @InjectDb() private readonly db: Db,
    private readonly users: UsersService,
    private readonly mailer: Mailer,
    private readonly config: ConfigService,
  ) {}

  /**
   * Lien de connexion : `PUBLIC_URL` si elle est définie, sinon l'adresse par laquelle
   * l'administrateur utilise la plateforme (en-tête Origin, contrôlé par l'anti-CSRF).
   */
  loginUrl(req: Request): string {
    const base =
      this.config.get<string>('PUBLIC_URL') ?? req.headers.origin ?? `${req.protocol}://${req.get('host')}`;
    return `${String(base).replace(/\/+$/, '')}/connexion`;
  }

  /** Nouveau compte : créé et annoncé ensemble (transaction annulée si l'e-mail échoue). */
  async createUser(input: Omit<CreateUserInput, 'password'>, loginUrl: string): Promise<PublicUser> {
    const password = generatePassword();
    const organizationName = await this.organizationName(input.organizationId);
    return this.db.transaction(async (tx) => {
      const user = await this.users.create({ ...input, password }, tx);
      await this.send(user, 'welcome', password, loginUrl, organizationName, 'rien n’a été créé');
      return user;
    });
  }

  /** Nouveau mot de passe : envoyé d'abord, enregistré ensuite (sessions du compte fermées). */
  async resetPassword(user: Recipient & { id: string }, loginUrl: string): Promise<void> {
    const password = generatePassword();
    await this.send(user, 'reset', password, loginUrl, null, 'mot de passe inchangé');
    await this.users.setPassword(user.id, password);
  }

  /**
   * Adresse corrigée : l'accès (nouveau mot de passe) part vers la nouvelle adresse, puis les deux
   * sont enregistrés ; rien n'est envoyé à l'ancienne, souvent mal saisie. Sessions fermées.
   */
  async changeEmail(
    user: Recipient & { id: string; organizationId: string | null },
    email: string,
    loginUrl: string,
  ): Promise<PublicUser> {
    if (email === user.email) throw new BadRequestException('C’est déjà l’adresse de ce compte.');
    if (await this.users.findByEmail(email)) throw new ConflictException('Un compte existe déjà avec cet e-mail');
    const password = generatePassword();
    const organizationName = await this.organizationName(user.organizationId);
    await this.send({ email, fullName: user.fullName }, 'email', password, loginUrl, organizationName, 'adresse et mot de passe inchangés');
    return this.users.setEmailAndPassword(user.id, email, password);
  }

  /** Envoie un e-mail d'accès ; en cas d'échec, 502 avec ce qu'il advient (`consequence`). */
  async send(
    user: Recipient,
    kind: AccessEmailKind,
    password: string,
    loginUrl: string,
    organizationName: string | null,
    consequence: string,
  ): Promise<void> {
    try {
      await this.mailer.send(
        accessEmail({
          to: { email: user.email, name: user.fullName },
          kind,
          password,
          loginUrl,
          organizationName,
          sender: this.config.get<string>('MAIL_FROM_NAME', "MonTour — File d'attente"),
        }),
      );
    } catch (e) {
      // La raison technique (service d'envoi, configuration) va au journal du serveur, jamais à l'écran.
      this.logger.error(`E-mail « ${kind} » non envoyé à ${user.email} : ${e instanceof Error ? e.message : String(e)}`);
      throw new BadGatewayException(
        `L’e-mail d’accès n’a pas pu être envoyé à ${user.email} : ${consequence}. ` +
          'Réessayez dans quelques minutes ; si le problème persiste, contactez le support de la plateforme.',
      );
    }
  }

  private async organizationName(id: string | null): Promise<string | null> {
    if (!id) return null;
    const [org] = await this.db.select({ name: organizations.name }).from(organizations).where(eq(organizations.id, id));
    return org?.name ?? null;
  }
}
