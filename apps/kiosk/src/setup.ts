/**
 * Premier démarrage de la borne : le technicien colle le lien d'appairage affiché dans
 * Administration > Équipements et choisit l'imprimante ; la configuration est écrite pour toute
 * la machine (dossier commun), sans fichier à éditer à la main.
 */
import { join } from 'node:path';
import { parseConfig, type KioskConfig } from './config.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `https://192.168.1.10/borne/<agence>?jeton=…` → adresse du serveur, agence, jeton. */
export function parsePairingLink(link: string): Pick<KioskConfig, 'serverUrl' | 'agencyId' | 'deviceToken'> {
  let url: URL;
  try {
    url = new URL(link.trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error();
  } catch {
    throw new Error('Collez le lien donné dans Administration > Équipements à l’enregistrement de la borne.');
  }
  const m = /^\/borne\/([^/]+)\/?$/.exec(url.pathname);
  if (!m || !UUID.test(m[1])) {
    throw new Error('Ce lien n’est pas le lien de la borne : enregistrez l’équipement comme « Borne tactile ».');
  }
  const token = url.searchParams.get('jeton')?.trim();
  if (!token) throw new Error('Le lien ne contient pas de jeton (?jeton=…) : copiez-le en entier.');
  return { serverUrl: url.origin, agencyId: m[1].toLowerCase(), deviceToken: token };
}

/**
 * Où lire et où écrire `config.json` : variable QMS_KIOSK_CONFIG, sinon le dossier commun de la
 * machine (C:\ProgramData\QMS\borne, valable pour tout compte Windows), sinon l'ancien
 * emplacement dans le dossier de l'utilisateur (lecture seulement).
 */
export function resolveConfigPath(o: {
  env?: string;
  programData: string;
  userData: string;
  exists: (path: string) => boolean;
}): { read: string | null; write: string } {
  if (o.env) return { read: o.env, write: o.env };
  const machine = join(o.programData, 'QMS', 'borne', 'config.json');
  const user = join(o.userData, 'config.json');
  const read = [machine, user].find((p) => o.exists(p)) ?? null;
  return { read, write: machine };
}

export interface SetupForm {
  link: string;
  printer: 'none' | 'tcp' | 'file';
  printerHost?: string;
  printerPort?: string;
  printerPath?: string;
  caFile?: string;
}

/** Formulaire du premier démarrage → configuration vérifiée (mêmes règles que config.json). */
export function configFromSetup(f: SetupForm): KioskConfig {
  const pairing = parsePairingLink(f.link);
  let printer: unknown = { type: 'none' };
  if (f.printer === 'tcp') {
    if (!f.printerHost?.trim()) throw new Error('Imprimante réseau : indiquez son adresse IP.');
    printer = { type: 'tcp', host: f.printerHost.trim(), port: Number(f.printerPort || 9100) };
  } else if (f.printer === 'file') {
    if (!f.printerPath?.trim()) throw new Error('Imprimante partagée : indiquez son nom de partage (\\\\localhost\\TM-T20) ou son port (COM3).');
    printer = { type: 'file', path: f.printerPath.trim() };
  }
  return parseConfig({ ...pairing, printer, kiosk: true, caFile: f.caFile?.trim() || undefined });
}
