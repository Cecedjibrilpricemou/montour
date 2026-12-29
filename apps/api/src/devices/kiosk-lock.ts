import type { ConfigService } from '@nestjs/config';

/**
 * Verrouillage imposé par le serveur (`KIOSK_LOCK_FORCED=true`, plateforme sur Internet) :
 * bornes et écrans de toutes les agences réservés aux équipements appairés.
 */
export const kioskLockForced = (config: ConfigService): boolean => config.get('KIOSK_LOCK_FORCED') === 'true';

export const FORCED_LOCK_MESSAGE =
  'Plateforme hébergée sur Internet : bornes et écrans sont réservés aux équipements appairés (jeton requis)';
