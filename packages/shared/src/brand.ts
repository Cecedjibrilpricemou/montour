/**
 * Couleurs d'un client (sa charte) et leur déclinaison automatique pour ses interfaces : borne,
 * écrans, espace du personnel. Seule la couleur principale est demandée ; le texte posé dessus et
 * l'accent sont choisis pour rester lisibles (contraste WCAG), quelle que soit la couleur choisie.
 */

/** Couleur au format #rrggbb, seul format accepté. */
export function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}

/** Jaune de signalisation : numéros appelés sur fond sombre, accent par défaut. */
export const DEFAULT_ACCENT = '#ffc72c';
const WHITE = '#ffffff';
/** Encre foncée de l'application, pour le texte sur une couleur claire. */
const DARK = '#13233f';

function rgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Rapport de contraste WCAG entre deux couleurs (1 à 21). */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Texte le plus lisible sur une couleur : blanc ou encre foncée. */
function inkOn(color: string): string {
  return contrastRatio(color, WHITE) >= contrastRatio(color, DARK) ? WHITE : DARK;
}

/** Mélange vers le noir (0 : inchangé, 1 : noir). */
function darken(hex: string, amount: number): string {
  return '#' + rgb(hex).map((v) => Math.round(v * (1 - amount)).toString(16).padStart(2, '0')).join('');
}

export interface BrandPalette {
  /** Fonds de marque : menu du personnel, bouton principal, borne et écrans. */
  brand: string;
  /** Texte et icônes posés sur `brand`. */
  brandInk: string;
  brandHover: string;
  /** Mise en avant sur `brand` : numéro appelé, entrée de menu active. */
  accent: string;
  /** Texte posé sur `accent`. */
  accentInk: string;
}

/**
 * Palette d'interface tirée des couleurs d'un client. La couleur secondaire sert d'accent si elle se
 * lit sur la principale (contraste 3 au moins) ; sinon le jaune de signalisation, sinon le texte de
 * la marque.
 */
export function brandPalette(primary: string, secondary?: string | null): BrandPalette {
  const brand = primary.toLowerCase();
  const brandInk = inkOn(brand);
  const accent =
    [secondary?.toLowerCase(), DEFAULT_ACCENT, brandInk].find(
      (c): c is string => isHexColor(c) && contrastRatio(c, brand) >= 3,
    ) ?? brandInk;
  return { brand, brandInk, brandHover: darken(brand, 0.14), accent, accentInk: inkOn(accent) };
}
