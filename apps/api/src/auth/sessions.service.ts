import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, lte } from 'drizzle-orm';
import { Subject } from 'rxjs';
import { InjectDb, type Db } from '../db/db.module.js';
import { loginChallenges, sessions, trustedDevices, users } from '../db/schema.js';
import type { AuthUser } from './auth.types.js';

/** La date de dernière activité n'est réécrite qu'au plus une fois par période (pas à chaque requête). */
const TOUCH_EVERY_MS = 5 * 60_000;
const PURGE_EVERY_MS = 60 * 60_000;

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

/**
 * Sessions du personnel, enregistrées en base. Le cookie porte un secret aléatoire de 256 bits ;
 * la base n'en garde que l'empreinte SHA-256, si bien qu'une copie de la base ne permet pas
 * d'ouvrir une session. Supprimer la ligne révoque la session immédiatement.
 */
@Injectable()
export class SessionsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SessionsService.name);
  private timer?: NodeJS.Timeout;

  /** Utilisateurs dont toutes les sessions viennent d'être révoquées (pour couper le temps réel). */
  readonly revoked$ = new Subject<string>();

  constructor(
    @InjectDb() private readonly db: Db,
    private readonly config: ConfigService,
  ) {}

  /** Durée de vie d'une session, en secondes (Max-Age du cookie). */
  get ttlSeconds(): number {
    return this.config.get<number>('SESSION_TTL_HOURS', 12) * 3600;
  }

  onModuleInit() {
    this.timer = setInterval(() => {
      this.purgeExpired().catch((e) => this.logger.warn(`Purge des sessions : ${e}`));
    }, PURGE_EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
    this.revoked$.complete();
  }

  /** Ouvre une session et renvoie le secret à mettre dans le cookie (jamais stocké tel quel). */
  async create(userId: string, meta: { ip?: string; userAgent?: string } = {}): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    await this.db.insert(sessions).values({
      id: hash(token),
      userId,
      expiresAt: new Date(Date.now() + this.ttlSeconds * 1000),
      ip: meta.ip ?? null,
      userAgent: meta.userAgent?.slice(0, 300) ?? null,
    });
    return token;
  }

  /**
   * Utilisateur d'une session valide (non expirée, compte actif), avec ses rôles et son
   * rattachement lus en base à chaque fois : un changement s'applique sans reconnexion.
   */
  async resolve(token: string | undefined): Promise<AuthUser | undefined> {
    if (!token) return undefined;
    const now = new Date();
    const [row] = await this.db
      .select({
        id: sessions.id,
        lastSeenAt: sessions.lastSeenAt,
        sub: users.id,
        roles: users.roles,
        organizationId: users.organizationId,
        agencyId: users.agencyId,
      })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(and(eq(sessions.id, hash(token)), gt(sessions.expiresAt, now), eq(users.active, true)));
    if (!row) return undefined;
    if (now.getTime() - row.lastSeenAt.getTime() > TOUCH_EVERY_MS) {
      await this.db.update(sessions).set({ lastSeenAt: now }).where(eq(sessions.id, row.id));
    }
    const { id: _id, lastSeenAt: _seen, ...user } = row;
    return user;
  }

  /** Ferme une session (déconnexion). Sans effet si elle n'existe plus. */
  async revoke(token: string | undefined): Promise<void> {
    if (!token) return;
    await this.db.delete(sessions).where(eq(sessions.id, hash(token)));
  }

  /**
   * Ferme toutes les sessions d'un utilisateur et retire la confiance de ses postes
   * (compte désactivé, mot de passe changé).
   */
  async revokeUser(userId: string): Promise<void> {
    await this.db.delete(sessions).where(eq(sessions.userId, userId));
    await this.db.delete(trustedDevices).where(eq(trustedDevices.userId, userId));
    this.revoked$.next(userId);
  }

  /** Supprime les sessions expirées (et les codes, postes de confiance expirés) ; renvoie le nombre de sessions. */
  async purgeExpired(): Promise<number> {
    const now = new Date();
    await this.db.delete(loginChallenges).where(lte(loginChallenges.expiresAt, now));
    await this.db.delete(trustedDevices).where(lte(trustedDevices.expiresAt, now));
    const rows = await this.db
      .delete(sessions)
      .where(lte(sessions.expiresAt, new Date()))
      .returning({ id: sessions.id });
    return rows.length;
  }
}
