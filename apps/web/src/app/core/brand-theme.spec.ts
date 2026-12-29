import { TestBed } from '@angular/core/testing';
import { BrandTheme } from './brand-theme';

describe('BrandTheme', () => {
  const root = document.documentElement;
  const v = (name: string) => root.style.getPropertyValue(name);
  afterEach(() => TestBed.inject(BrandTheme).reset());

  it('couleur foncée : fond de marque, texte blanc, accent choisi', () => {
    TestBed.inject(BrandTheme).apply('#C8102E', '#ffffff');
    expect(v('--brand')).toBe('#c8102e');
    expect(v('--brand-ink')).toBe('#ffffff');
    expect(v('--signal')).toBe('#ffffff');
    expect(root.dataset['brand']).toBe('#c8102e');
  });

  it('couleur claire : texte foncé pour rester lisible', () => {
    TestBed.inject(BrandTheme).apply('#ffd200');
    expect(v('--brand-ink')).not.toBe('#ffffff');
  });

  it('sans couleur : retour aux couleurs de la plateforme', () => {
    const theme = TestBed.inject(BrandTheme);
    theme.apply('#c8102e');
    theme.apply(null);
    expect(v('--brand')).toBe('');
    expect(root.dataset['brand']).toBeUndefined();
  });
});
