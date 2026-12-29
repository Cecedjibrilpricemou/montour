export type TileDensity = 'large' | 'medium' | 'compact';

export interface ServiceLayout {
  /** Nombre de pages (une borne tactile ne défile pas : au-delà de 12 services, on pagine). */
  pages: number;
  /** Services par page, répartis à parts égales (14 → 7 + 7, jamais 12 + 2). */
  perPage: number;
  /** Grille pour un écran en largeur ; en hauteur, colonnes et lignes s'échangent. */
  cols: number;
  rows: number;
  density: TileDensity;
}

/** Au-delà, les tuiles deviendraient trop petites pour un doigt sur une borne de 19 à 22 pouces. */
export const MAX_PER_PAGE = 12;

/**
 * Grille des services selon leur nombre : 4 à la banque, souvent bien plus à l'hôpital.
 * Tout tient à l'écran, sans défilement ; les tuiles rétrécissent par paliers, puis on pagine.
 */
export function serviceLayout(count: number): ServiceLayout {
  const pages = Math.max(1, Math.ceil(count / MAX_PER_PAGE));
  const perPage = Math.ceil(count / pages);
  if (perPage <= 3) return { pages, perPage, cols: Math.max(1, perPage), rows: 1, density: 'large' };
  if (perPage <= 4) return { pages, perPage, cols: 2, rows: 2, density: 'large' };
  if (perPage <= 6) return { pages, perPage, cols: 3, rows: 2, density: 'large' };
  if (perPage <= 9) return { pages, perPage, cols: 3, rows: 3, density: 'medium' };
  return { pages, perPage, cols: 4, rows: 3, density: 'compact' };
}
