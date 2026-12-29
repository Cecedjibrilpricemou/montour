import {
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { and, eq, gt, inArray } from 'drizzle-orm';
import { InjectDb, type Db } from '../db/db.module.js';
import { loginChallenges, trustedDevices, users } from '../db/schema.js';
import { Mailer } from '../mail/mailer.js';
import { otpEmail } from '../mail/otp-email.js';

const MAX_ATTEMPTS = 5;
const MAX_SENDS = 5;
const RESEND_AFTER_S = 60;
/** Nombre de postes de confiance retenus dans un même navigateur (plusieurs agents par poste). */
const MAX_TRUSTED_PER_BROWSER = 5;

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const token = () => randomBytes(32).toString('base64url');
const newCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0');
const codeHash = (challenge: string, code: string) => sha(`${challenge}:${code}`);

/** a***t@otp.test : assez pour reconnaître sa boîte, pas assez pour la donner à un inconnu. */
export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain) return '***';
  const masked = local.length <= 2 ? `${local[0]}***` : `${local[0]}***${local.at(-1)}`;
  return `${masked}@${domain}`;
}

export interface OtpChallenge {
  otpRequired: true;
  challenge: string;
  email: string;
  expiresAt: string;
  resendInSeconds: number;
  /** Durée de la confiance proposée pour ce poste (0 : option masquée). */
  trustDays: number;
}

/**
 * Second facteur par e-mail. Le défi (secret aléatoire) est remis au navigateur ; la base garde son
 * empreinte et celle de (défi + code). 5 essais par code, renvoi après 60 s, 5 envois au plus.
 * Postes de confiance : un cookie qui dispense du code pendant `OTP_TRUST_DAYS` jours.
 */
@Injectable()
export class OtpService {
  private readonly logger = new Logger(OtpService.name);

  constructor(
    @InjectDb() private readonly db: Db,
    private readonly config: ConfigService,
    private readonly mailer: Mailer,
  ) {}

  get enabled(): boolean {
    return this.config.get<string>('OTP_MODE') === 'email';
  }

  get trustDays(): number {
    return this.config.get<number>('OTP_TRUST_DAYS', 30);
  }

  private get ttlMinutes(): number {
    return this.config.get<number>('OTP_TTL_MINUTES', 10);
  }

  /** Démarre une connexion en attente du code et envoie l'e-mail. 503 si l'envoi échoue. */
  async start(user: { id: string; email: string; fullName: string }): Promise<OtpChallenge> {
    const challenge = token();
    const code = newCode();
    const expiresAt = new Date(Date.now() + this.ttlMinutes * 60_000);
    // Une seule connexion en attente par utilisateur.
    await this.db.delete(loginChallenges).where(eq(loginChallenges.userId, user.id));
    await this.db.insert(loginChallenges).values({
      id: sha(challenge),
      userId: user.id,
      codeHash: codeHash(challenge, code),
      expiresAt,
    });
    await this.deliver(sha(challenge), user, code);
    return { otpRequired: true, challenge, email: maskEmail(user.email), expiresAt: expiresAt.toISOString(), resendInSeconds: RESEND_AFTER_S, trustDays: this.trustDays };
  }

  /** Vérifie le code ; renvoie l'identifiant de l'utilisateur. Le défi est détruit en cas de succès. */
  async verify(challenge: string, code: string): Promise<string> {
    const id = sha(challenge);
    const [row] = await this.db.select().from(loginChallenges).where(eq(loginChallenges.id, id));
    if (!row) throw new UnauthorizedException('Code invalide. Recommencez la connexion.');
    if (row.expiresAt.getTime() <= Date.now()) {
      await this.db.delete(loginChallenges).where(eq(loginChallenges.id, id));
      throw new UnauthorizedException('Code expiré. Recommencez la connexion pour en recevoir un nouveau.');
    }
    const expected = Buffer.from(row.codeHash, 'hex');
    const given = Buffer.from(codeHash(challenge, code.trim()), 'hex');
    if (!timingSafeEqual(expected, given)) {
      const attempts = row.attempts + 1;
      if (attempts >= MAX_ATTEMPTS) {
        await this.db.delete(loginChallenges).where(eq(loginChallenges.id, id));
        throw new UnauthorizedException('Trop d’essais. Recommencez la connexion.');
      }
      await this.db.update(loginChallenges).set({ attempts }).where(eq(loginChallenges.id, id));
      const left = MAX_ATTEMPTS - attempts;
      throw new UnauthorizedException(`Code incorrect. ${left} essai${left > 1 ? 's' : ''} restant${left > 1 ? 's' : ''}.`);
    }
    await this.db.delete(loginChallenges).where(eq(loginChallenges.id, id));
    return row.userId;
  }

  /** Nouveau code pour la même connexion (l'ancien ne marche plus). */
  async resend(challenge: string): Promise<Pick<OtpChallenge, 'expiresAt' | 'resendInSeconds'>> {
    const id = sha(challenge);
    const [row] = await this.db
      .select({ c: loginChallenges, email: users.email, fullName: users.fullName })
      .from(loginChallenges)
      .innerJoin(users, eq(users.id, loginChallenges.userId))
      .where(eq(loginChallenges.id, id));
    if (!row) throw new UnauthorizedException('Connexion expirée. Recommencez.');
    const wait = RESEND_AFTER_S - Math.floor((Date.now() - row.c.lastSentAt.getTime()) / 1000);
    if (wait > 0) throw new HttpException(`Patientez ${wait} s avant de demander un nouveau code.`, HttpStatus.TOO_MANY_REQUESTS);
    if (row.c.sends >= MAX_SENDS) {
      await this.db.delete(loginChallenges).where(eq(loginChallenges.id, id));
      throw new HttpException('Trop de codes envoyés. Recommencez la connexion.', HttpStatus.TOO_MANY_REQUESTS);
    }
    const code = newCode();
    const expiresAt = new Date(Date.now() + this.ttlMinutes * 60_000);
    await this.db
      .update(loginChallenges)
      .set({ codeHash: codeHash(challenge, code), attempts: 0, sends: row.c.sends + 1, lastSentAt: new Date(), expiresAt })
      .where(eq(loginChallenges.id, id));
    await this.deliver(id, { id: row.c.userId, email: row.email, fullName: row.fullName }, code);
    return { expiresAt: expiresAt.toISOString(), resendInSeconds: RESEND_AFTER_S };
  }

  private async deliver(challengeId: string, user: { id: string; email: string; fullName: string }, code: string) {
    try {
      await this.mailer.send(
        otpEmail({
          to: { email: user.email, name: user.fullName },
          code,
          minutes: this.ttlMinutes,
          sender: this.config.get<string>('MAIL_FROM_NAME', "MonTour — File d'attente"),
        }),
      );
    } catch (e) {
      await this.db.delete(loginChallenges).where(eq(loginChallenges.id, challengeId));
      this.logger.warn(`Code non envoyé à l'utilisateur ${user.id} : ${e instanceof Error ? e.message : e}`);
      throw new ServiceUnavailableException(
        "Le code n'a pas pu être envoyé par e-mail (connexion Internet ?). Réessayez dans un instant, " +
          'ou connectez-vous depuis un poste de confiance.',
      );
    }
  }

  // ── Postes de confiance ────────────────────────────────────────────────

  /** Jetons de confiance contenus dans le cookie (plusieurs agents peuvent partager un poste). */
  static parseTrusted(cookie: string | undefined): string[] {
    return (cookie ?? '').split('.').filter((t) => /^[A-Za-z0-9_-]{20,}$/.test(t)).slice(0, MAX_TRUSTED_PER_BROWSER);
  }

  /** Ce navigateur est-il un poste de confiance pour cet utilisateur ? */
  async isTrusted(userId: string, tokens: string[]): Promise<boolean> {
    if (!tokens.length || this.trustDays === 0) return false;
    const [row] = await this.db
      .select({ id: trustedDevices.id })
      .from(trustedDevices)
      .where(
        and(
          inArray(trustedDevices.id, tokens.map(sha)),
          eq(trustedDevices.userId, userId),
          gt(trustedDevices.expiresAt, new Date()),
        ),
      );
    if (!row) return false;
    await this.db.update(trustedDevices).set({ lastUsedAt: new Date() }).where(eq(trustedDevices.id, row.id));
    return true;
  }

  /** Enregistre ce navigateur comme poste de confiance ; renvoie la nouvelle valeur du cookie. */
  async trust(userId: string, existing: string[], userAgent?: string): Promise<string> {
    const t = token();
    await this.db.insert(trustedDevices).values({
      id: sha(t),
      userId,
      expiresAt: new Date(Date.now() + this.trustDays * 86_400_000),
      userAgent: userAgent?.slice(0, 300) ?? null,
    });
    return [t, ...existing].slice(0, MAX_TRUSTED_PER_BROWSER).join('.');
  }
}
