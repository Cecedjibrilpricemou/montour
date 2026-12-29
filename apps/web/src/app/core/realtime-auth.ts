import type { DeviceStore } from './device.store';
import type { RealtimeAuth } from './realtime';

/** Écran appairé : jeton d'équipement ; sinon identifiant d'agence (agence non verrouillée). */
export function displayAuth(device: DeviceStore, agencyId: string): RealtimeAuth {
  const token = device.token();
  return token ? { deviceToken: token } : { agencyId };
}
