import { TestBed } from '@angular/core/testing';
import { EN } from './i18n/en';
import { FR } from './i18n/fr';
import { format, I18n, LANGUAGE_KEY } from './i18n';

describe('Langue de l’interface', () => {
  beforeEach(() => localStorage.clear());

  const make = () => TestBed.inject(I18n);

  it('les textes anglais couvrent exactement les clés françaises, sans texte vide', () => {
    expect(Object.keys(EN).sort()).toEqual(Object.keys(FR).sort());
    for (const [k, v] of Object.entries(EN)) expect(v.trim(), k).not.toBe('');
    // Les repères {nom} sont les mêmes dans les deux langues.
    const marks = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
    for (const k of Object.keys(FR) as (keyof typeof FR)[]) expect(marks(EN[k]), k).toEqual(marks(FR[k]));
  });

  it('français par défaut ; anglais au choix, tout de suite et pour la page', () => {
    const i18n = make();
    expect(i18n.t('login.submit')).toBe('Se connecter');
    i18n.use('en');
    expect(i18n.t('login.submit')).toBe('Sign in');
    TestBed.tick();
    expect(document.documentElement.lang).toBe('en');
    expect(i18n.locale()).toBe('en-GB');
  });

  it('retenue sur ce poste pour la prochaine visite', () => {
    make().use('en');
    TestBed.tick();
    expect(localStorage.getItem(LANGUAGE_KEY)).toBe('en');
    TestBed.resetTestingModule();
    expect(TestBed.inject(I18n).t('login.title')).toBe('Sign in');
  });

  it('une langue non proposée est ignorée', () => {
    localStorage.setItem(LANGUAGE_KEY, 'sus');
    const i18n = make();
    expect(i18n.lang()).toBe('fr');
    i18n.use('sus' as 'fr');
    expect(i18n.lang()).toBe('fr');
  });

  it('remplace les repères et accorde les pluriels selon la langue', () => {
    const i18n = make();
    expect(i18n.t('login.board.counterN', { n: 3 })).toBe('Guichet 3');
    expect(i18n.tn('shell.unread', 0)).toBe('0 message non lu');
    expect(i18n.tn('shell.unread', 2)).toBe('2 messages non lus');
    i18n.use('en');
    expect(i18n.tn('shell.unread', 0)).toBe('0 unread messages');
    expect(i18n.tn('shell.unread', 1)).toBe('1 unread message');
    expect(format('{a} et {b}', { a: 1 })).toBe('1 et {b}');
  });

  it('dates dans la langue courante', () => {
    const i18n = make();
    const d = new Date(2026, 11, 29, 9, 41);
    expect(i18n.date(d, { day: 'numeric', month: 'long' })).toBe('29 décembre');
    i18n.use('en');
    expect(i18n.date(d, { day: 'numeric', month: 'long' })).toBe('29 December');
  });
});
