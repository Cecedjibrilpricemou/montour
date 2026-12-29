import { serviceLayout } from './kiosk-layout';

describe('Grille des services de la borne', () => {
  it('peu de services : grandes tuiles', () => {
    expect(serviceLayout(2)).toEqual({ pages: 1, perPage: 2, cols: 2, rows: 1, density: 'large' });
    expect(serviceLayout(4)).toEqual({ pages: 1, perPage: 4, cols: 2, rows: 2, density: 'large' });
    expect(serviceLayout(6)).toEqual({ pages: 1, perPage: 6, cols: 3, rows: 2, density: 'large' });
  });

  it('plus de services : tuiles moyennes puis compactes, toujours sur un seul écran jusqu’à 12', () => {
    expect(serviceLayout(8)).toMatchObject({ pages: 1, cols: 3, rows: 3, density: 'medium' });
    expect(serviceLayout(12)).toMatchObject({ pages: 1, cols: 4, rows: 3, density: 'compact' });
  });

  it('au-delà de 12 : pages équilibrées (14 → 7 + 7, 26 → 9 + 9 + 8)', () => {
    expect(serviceLayout(14)).toMatchObject({ pages: 2, perPage: 7, density: 'medium' });
    expect(serviceLayout(26)).toMatchObject({ pages: 3, perPage: 9, cols: 3, rows: 3 });
  });

  it('aucun service : une page vide, sans erreur', () => {
    expect(serviceLayout(0)).toMatchObject({ pages: 1, perPage: 0 });
  });
});
