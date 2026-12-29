import { ConflictException, Injectable, type NestMiddleware } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NextFunction, Request, Response } from 'express';

/** Écritures permises sur le serveur central : connexion, réception des agences, comptes du cloud. Les clients viennent des agences. */
const CLOUD_WRITABLE = /^\/api\/(auth|sync|users)(\/|$)/;
const READS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Sur le serveur central, la file d'attente et le paramétrage des agences sont en lecture seule :
 * ils sont recopiés depuis les agences, et une modification faite ici serait écrasée au prochain envoi.
 */
@Injectable()
export class CloudReadOnlyMiddleware implements NestMiddleware {
  private readonly cloud: boolean;
  constructor(config: ConfigService) {
    this.cloud = config.get('APP_MODE') === 'cloud';
  }

  use(req: Request, _res: Response, next: NextFunction) {
    if (!this.cloud || READS.has(req.method) || CLOUD_WRITABLE.test(req.originalUrl)) return next();
    next(
      new ConflictException(
        'Serveur central : la file et le paramétrage se gèrent depuis le serveur de l’agence',
      ),
    );
  }
}
