import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { VisitsService } from './visits.service.js';

/** Fréquence de la passe : un rappel part au plus 30 s après son heure. */
const EVERY_MS = 30_000;

/**
 * Toutes les 30 s, relance l'hôte qui ne répond pas, puis prévient l'accueil (`VISIT_FOLLOW_UP`).
 * Désactivé en test (les tests appellent `followUp()` en maîtrisant l'horloge) et sur le serveur
 * central, qui ne fait que recopier l'activité des agences.
 */
@Injectable()
export class VisitFollowUpScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(VisitFollowUpScheduler.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly visits: VisitsService,
    private readonly config: ConfigService,
  ) {}

  onApplicationBootstrap() {
    if (this.config.get('NODE_ENV') === 'test') return;
    if (this.config.get('APP_MODE') === 'cloud') return;
    this.timer = setInterval(() => void this.tick(), EVERY_MS);
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const { reminded, escalated } = await this.visits.followUp();
      if (reminded || escalated) this.logger.log(`Visites sans réponse : ${reminded} rappel(s) à l’hôte, ${escalated} signalée(s) à l’accueil`);
    } catch (e) {
      this.logger.error('Échec de la relance des visites sans réponse', e as Error);
    } finally {
      this.running = false;
    }
  }
}
