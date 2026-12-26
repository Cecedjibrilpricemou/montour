import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { QueueService } from './queue.service.js';

/**
 * Toutes les 5 s, rend à la file les tickets proposés depuis plus de 30 s sans réponse,
 * pour qu'un autre agent soit relancé (slide 6). Désactivé en test : les tests appellent
 * `expireOffers()` directement pour maîtriser l'horloge.
 */
@Injectable()
export class OfferExpiryScheduler
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(OfferExpiryScheduler.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly queue: QueueService,
    private readonly config: ConfigService,
  ) {}

  onApplicationBootstrap() {
    if (this.config.get('NODE_ENV') === 'test') return;
    // Le serveur central ne fait que recopier l'activité des agences : il ne touche pas aux tickets.
    if (this.config.get('APP_MODE') === 'cloud') return;
    this.timer = setInterval(() => void this.tick(), 5_000);
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const n = await this.queue.expireOffers();
      if (n)
        this.logger.log(`${n} proposition(s) sans réponse rendue(s) à la file`);
    } catch (e) {
      this.logger.error(
        'Échec du traitement des propositions expirées',
        e as Error,
      );
    } finally {
      this.running = false;
    }
  }
}
