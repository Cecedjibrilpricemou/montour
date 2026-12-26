import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { InjectDb, type Db } from '../db/db.module.js';
import { agencies } from '../db/schema.js';
import { DevicesService } from './devices.service.js';

export const DEVICE_TOKEN_HEADER = 'x-device-token';

/**
 * Accès aux routes de borne et d'affichage d'une agence.
 * - Jeton d'équipement fourni : il doit appartenir à cette agence.
 * - Pas de jeton : accepté seulement si l'agence n'est pas « borne verrouillée ».
 */
@Injectable()
export class KioskAccessGuard implements CanActivate {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly devices: DevicesService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const agencyId: string | undefined = req.params?.agencyId;
    const token: string | undefined = req.headers[DEVICE_TOKEN_HEADER];

    if (token) {
      const device = await this.devices.authenticate(token);
      if (!device)
        throw new UnauthorizedException('Équipement inconnu ou retiré');
      if (device.agencyId !== agencyId)
        throw new ForbiddenException(
          'Cet équipement appartient à une autre agence',
        );
      req.device = device;
      return true;
    }

    const [agency] = agencyId
      ? await this.db
          .select({ locked: agencies.kioskLocked })
          .from(agencies)
          .where(eq(agencies.id, agencyId))
      : [];
    if (agency?.locked)
      throw new UnauthorizedException(
        "Borne verrouillée : jeton d'équipement requis",
      );
    return true;
  }
}
