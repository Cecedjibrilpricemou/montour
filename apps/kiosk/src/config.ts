/** Configuration de la borne, lue dans `config.json` (dossier de données de l'application). */

export type PrinterConfig =
  | { type: 'none' }
  /** Imprimante réseau (port RAW 9100). */
  | { type: 'tcp'; host: string; port: number; timeoutMs?: number }
  /** Imprimante partagée sous Windows (`\\localhost\TM-T20`) ou port série (`COM3`). */
  | { type: 'file'; path: string };

export interface KioskConfig {
  /** Serveur local de l'agence, par exemple http://192.168.1.10:3004 */
  serverUrl: string;
  agencyId: string;
  /** Jeton d'appairage obtenu dans Administration > Équipements. */
  deviceToken: string;
  printer: PrinterConfig;
  /** Plein écran verrouillé (désactiver seulement pour la maintenance). */
  kiosk: boolean;
  /**
   * Serveur en https : fichier `ca.crt` de l'autorité de l'agence, si elle n'est pas installée
   * dans Windows. La borne n'accepte alors que le certificat du serveur signé par elle.
   */
  caFile?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(field: string, why: string): never {
  throw new Error(`Configuration de la borne : ${field} ${why}`);
}

export function parseConfig(input: unknown): KioskConfig {
  if (!input || typeof input !== 'object') throw new Error('Configuration de la borne : un objet JSON est attendu');
  const c = input as Record<string, unknown>;

  let serverUrl: string;
  try {
    const u = new URL(String(c.serverUrl));
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error();
    serverUrl = u.origin + u.pathname.replace(/\/+$/, '');
  } catch {
    fail('serverUrl', 'doit être une adresse http(s), par exemple http://192.168.1.10:3004');
  }
  if (typeof c.agencyId !== 'string' || !UUID.test(c.agencyId)) fail('agencyId', "doit être l'identifiant de l'agence");
  if (typeof c.deviceToken !== 'string' || !c.deviceToken.trim()) fail('deviceToken', "est requis (Administration > Équipements)");

  let caFile: string | undefined;
  if (c.caFile !== undefined && c.caFile !== null && c.caFile !== '') {
    if (typeof c.caFile !== 'string') fail('caFile', 'doit être le chemin du fichier ca.crt');
    if (!serverUrl.startsWith('https:')) fail('caFile', 'ne sert qu’avec une adresse https (serverUrl)');
    caFile = c.caFile;
  }

  return {
    serverUrl,
    agencyId: c.agencyId,
    deviceToken: c.deviceToken.trim(),
    printer: parsePrinter(c.printer),
    kiosk: c.kiosk !== false,
    ...(caFile ? { caFile } : {}),
  };
}

function parsePrinter(input: unknown): PrinterConfig {
  if (input === undefined || input === null) return { type: 'none' };
  const p = input as Record<string, unknown>;
  switch (p.type) {
    case 'none':
      return { type: 'none' };
    case 'tcp': {
      if (typeof p.host !== 'string' || !p.host) fail('printer.host', "est requis pour une imprimante réseau");
      const port = p.port === undefined ? 9100 : Number(p.port);
      if (!Number.isInteger(port) || port < 1 || port > 65535) fail('printer.port', 'est invalide');
      return { type: 'tcp', host: p.host, port };
    }
    case 'file':
      if (typeof p.path !== 'string' || !p.path) fail('printer.path', 'est requis pour une imprimante partagée');
      return { type: 'file', path: p.path };
    default:
      fail('printer.type', 'doit valoir "tcp", "file" ou "none"');
  }
}

/** Page de la borne ; la page range le jeton puis le retire de l'adresse. */
export function kioskUrl(c: KioskConfig): string {
  return `${c.serverUrl}/borne/${c.agencyId}?jeton=${encodeURIComponent(c.deviceToken)}`;
}
