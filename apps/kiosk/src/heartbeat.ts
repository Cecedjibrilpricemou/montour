import { HEARTBEAT_INTERVAL_SECONDS, type DeviceState } from '@qms/shared';
import type { KioskConfig } from './config.ts';
import type { PrinterState } from './escpos.ts';
import type { Printer } from './printer.ts';

/** Envoie un signe de vie ; renvoie false si le serveur ne l'a pas accepté (jamais d'exception). */
export async function sendHeartbeat(
  cfg: Pick<KioskConfig, 'serverUrl' | 'deviceToken'>,
  printer: PrinterState | null,
  appVersion: string,
  fetchFn: typeof fetch = fetch,
): Promise<boolean> {
  const state: DeviceState = printer ? { printer, appVersion } : { appVersion };
  try {
    const res = await fetchFn(`${cfg.serverUrl}/api/devices/heartbeat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-device-token': cfg.deviceToken },
      body: JSON.stringify({ state }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.warn(`[borne] signe de vie : réponse ${res.status}`);
    return res.ok;
  } catch (e) {
    console.warn(`[borne] signe de vie : ${e instanceof Error ? e.message : e}`);
    return false;
  }
}

/** Signe de vie toutes les 15 s, avec l'état de l'imprimante lu juste avant. */
export function startHeartbeat(
  cfg: KioskConfig,
  printer: Printer,
  appVersion: string,
  onResult?: (ok: boolean) => void,
  fetchFn: typeof fetch = fetch,
) {
  let running = false;
  const beat = async () => {
    if (running) return;
    running = true;
    try {
      onResult?.(await sendHeartbeat(cfg, await printer.status(), appVersion, fetchFn));
    } finally {
      running = false;
    }
  };
  void beat();
  const timer = setInterval(() => void beat(), HEARTBEAT_INTERVAL_SECONDS * 1000);
  return () => clearInterval(timer);
}
