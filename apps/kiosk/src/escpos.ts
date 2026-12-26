/**
 * Commandes ESC/POS pour imprimante thermique 80 mm (Epson TM-T20 et compatibles).
 * Sans dépendance : les octets sont produits ici et envoyés tels quels à l'imprimante.
 */
import type { PrintableTicket } from '@qms/shared';

const ESC = 0x1b;
const GS = 0x1d;
const DLE = 0x10;
const LF = 0x0a;

/** État de l'imprimante, au format du signe de vie (`DeviceState.printer`). */
export interface PrinterState {
  online: boolean;
  paper?: 'OK' | 'LOW' | 'OUT';
  coverOpen?: boolean;
  jam?: boolean;
}

/** Page de code CP858 (Europe de l'Ouest, avec €) : numéro 19 dans `ESC t`. */
const CP858_TABLE = 19;
const CP858: Record<string, number> = {
  Ç: 0x80, ü: 0x81, é: 0x82, â: 0x83, ä: 0x84, à: 0x85, å: 0x86, ç: 0x87, ê: 0x88, ë: 0x89, è: 0x8a, ï: 0x8b,
  î: 0x8c, ì: 0x8d, Ä: 0x8e, Å: 0x8f, É: 0x90, æ: 0x91, Æ: 0x92, ô: 0x93, ö: 0x94, ò: 0x95, û: 0x96, ù: 0x97,
  ÿ: 0x98, Ö: 0x99, Ü: 0x9a, ø: 0x9b, '£': 0x9c, Ø: 0x9d, '×': 0x9e, á: 0xa0, í: 0xa1, ó: 0xa2, ú: 0xa3,
  ñ: 0xa4, Ñ: 0xa5, ª: 0xa6, º: 0xa7, '¿': 0xa8, '«': 0xae, '»': 0xaf, Á: 0xb5, Â: 0xb6, À: 0xb7, Ê: 0xd2,
  Ë: 0xd3, È: 0xd4, '€': 0xd5, Í: 0xd6, Î: 0xd7, Ï: 0xd8, Ó: 0xe0, Ô: 0xe2, Ò: 0xe3, Ú: 0xe9, Û: 0xea,
  Ù: 0xeb, '°': 0xf8,
};
/** Typographie courante ramenée à l'ASCII. */
const FALLBACK: Record<string, string> = {
  '’': "'", '‘': "'", '“': '"', '”': '"', '–': '-', '—': '-', '…': '...', '\u00a0': ' ', '\u202f': ' ',
};

/** Texte vers octets CP858 ; tout caractère non imprimable devient « ? » (jamais un octet de commande). */
export function encodeText(text: string): Uint8Array {
  const out: number[] = [];
  for (const ch of text) {
    const alt = FALLBACK[ch];
    if (alt) {
      for (const c of alt) out.push(c.charCodeAt(0));
      continue;
    }
    const code = ch.charCodeAt(0);
    if (ch.length === 1 && code >= 0x20 && code < 0x7f) out.push(code);
    else out.push(CP858[ch] ?? 0x3f);
  }
  return Uint8Array.from(out);
}

class Builder {
  private bytes: number[] = [];
  raw(...b: number[]) {
    this.bytes.push(...b);
    return this;
  }
  text(s: string) {
    this.bytes.push(...encodeText(s));
    return this;
  }
  line(s = '') {
    return this.text(s).raw(LF);
  }
  /** Largeur et hauteur multipliées (1 à 8). */
  size(w: number, h: number) {
    return this.raw(GS, 0x21, ((w - 1) << 4) | (h - 1));
  }
  bold(on: boolean) {
    return this.raw(ESC, 0x45, on ? 1 : 0);
  }
  center() {
    return this.raw(ESC, 0x61, 1);
  }
  build() {
    return Uint8Array.from(this.bytes);
  }
}

function peopleLine(n: number): string {
  if (n <= 0) return 'Vous êtes le prochain';
  return n === 1 ? '1 personne devant vous' : `${n} personnes devant vous`;
}

/** Ticket de la borne : agence, numéro en très grand, service, attente, date, coupe. */
export function encodeTicket(t: PrintableTicket, now: Date = new Date(t.createdAt)): Uint8Array {
  const date = now.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
  return new Builder()
    .raw(ESC, 0x40) // initialisation
    .raw(ESC, 0x74, CP858_TABLE)
    .center()
    .bold(true)
    .line(t.agencyName)
    .bold(false)
    .line()
    .size(4, 4)
    .bold(true)
    .line(t.number)
    .bold(false)
    .size(2, 2)
    .line(t.serviceName)
    .size(1, 1)
    .line()
    .line(peopleLine(t.peopleAhead))
    .line(`Attente estimée : ${t.estimatedWaitMinutes} min`)
    .line()
    .line('Surveillez l’écran : votre numéro')
    .line('et votre guichet y seront annoncés.')
    .line()
    .line(date)
    .raw(GS, 0x56, 0x42, 3) // avance de 3 lignes puis coupe partielle
    .build();
}

/** Requêtes d'état en temps réel : imprimante, cause hors ligne, erreur, capteur papier. */
export const STATUS_QUERIES: readonly Uint8Array[] = [1, 2, 3, 4].map((n) => Uint8Array.from([DLE, 0x04, n]));

/**
 * Réponses aux 4 requêtes `DLE EOT n` (un octet chacune) vers l'état de l'imprimante.
 * n=1 bit 3 : hors ligne ; n=2 bit 2 : capot ouvert ; n=3 bit 3 : erreur de coupe (bourrage) ;
 * n=4 bits 2-3 : papier bientôt épuisé, bits 5-6 : papier épuisé.
 */
export function parseStatus(bytes: ArrayLike<number>): PrinterState {
  if (bytes.length < 4) return { online: false };
  const [printer, offline, error, paper] = Array.from(bytes);
  return {
    online: (printer & 0x08) === 0,
    paper: paper & 0x60 ? 'OUT' : paper & 0x0c ? 'LOW' : 'OK',
    coverOpen: (offline & 0x04) !== 0,
    jam: (error & 0x08) !== 0,
  };
}
