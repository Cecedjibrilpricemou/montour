import { TestBed } from '@angular/core/testing';
import { I18n } from '../../core/i18n';
import type { HttpTestingController } from '@angular/common/http/testing';
import { renderPage } from '../../../testing/render-page';
import type { Client, Sector } from '../../core/models';
import { ECOLE, sectorsFixture } from '../../../testing/sectors';
import { DashboardPage } from './dashboard.page';

const doc = (code: string) => ({ code, filename: `${code}.pdf`, mime: 'application/pdf', size: 1000, uploadedAt: '2026-12-20T09:00:00Z' });
const BANK_ALL = ['RCCM', 'NIF', 'STATUTS', 'AGREMENT_BCRG', 'ID_REPRESENTANT', 'DESIGNATION_ADMIN', 'CONTRAT'];

const CLIENTS: Client[] = [
  {
    id: 'o1', name: 'Banque du Fleuve', sector: 'BANK', brandColor: null, accentColor: null, createdAt: '2026-12-24T09:00:00Z', admins: 1,
    agencies: [{ id: 'a1', code: 'KALOUM', name: 'Kaloum', counters: 4 }, { id: 'a2', code: 'MATAM', name: 'Matam', counters: 2 }],
    documents: BANK_ALL.map(doc),
  },
  {
    id: 'o2', name: 'United Bank', sector: 'BANK', brandColor: null, accentColor: null, createdAt: '2026-12-25T09:00:00Z', admins: 2,
    agencies: [{ id: 'a3', code: 'UBA', name: 'UBA', counters: 5 }],
    documents: [doc('RCCM')],
  },
  {
    id: 'o3', name: 'Hôpital de Donka', sector: 'HOSPITAL', brandColor: null, accentColor: null, createdAt: '2026-12-26T09:00:00Z', admins: 1,
    agencies: [{ id: 'a4', code: 'DONKA', name: 'Donka', counters: 8 }],
    documents: [],
  },
];

let http: HttpTestingController;
afterEach(() => http?.verify());

async function setup(clients: Client[] = CLIENTS, mode: 'agency' | 'cloud' = 'agency', sectors: Sector[] = sectorsFixture()) {
  const p = await renderPage(DashboardPage, { roles: ['SUPER_ADMIN'] });
  http = p.http;
  http.expectOne('/api/health').flush({ status: 'ok', database: 'up', mode, time: '2026-12-26T10:00:00Z' });
  await p.flush();
  http.expectOne('/api/sectors').flush(sectors);
  http.expectOne('/api/organizations').flush(clients);
  await p.flush();
  return p;
}
const tile = (el: HTMLElement, sector: string) => el.querySelector<HTMLAnchorElement>(`[data-sector="${sector}"]`)!;
const text = (e: Element | null) => e?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

describe('Tableau de bord de l’éditeur', () => {
  it('nombre de clients par secteur, chaque secteur menant à sa liste', async () => {
    const { el } = await setup();
    expect(text(el.querySelector('[data-testid="total"]'))).toContain('3');
    expect(text(tile(el, 'BANK'))).toContain('Banques');
    expect(text(tile(el, 'BANK'))).toMatch(/\b2\b/);
    expect(text(tile(el, 'BANK'))).toContain('3 agences · 11 guichets');
    expect(text(tile(el, 'HOSPITAL'))).toMatch(/Hôpitaux.*\b1\b/);
    expect(text(tile(el, 'CLINIC'))).toMatch(/Cliniques.*\b0\b/);
    expect(tile(el, 'BANK').getAttribute('href')).toBe('/clients?secteur=BANK');
  });

  it('un secteur ajouté (école) a sa tuile, à sa couleur ; un secteur désactivé sans client n’en a plus', async () => {
    const school = { id: 'o9', name: 'Groupe scolaire Kipé', sector: 'ECOLE', brandColor: null, accentColor: null, createdAt: '2026-12-25T09:00:00Z', admins: 1, agencies: [], documents: [] };
    const { el } = await setup([...CLIENTS, school], 'agency', [...sectorsFixture({ CLINIC: { active: false } }), ECOLE]);
    expect(text(tile(el, 'ECOLE'))).toMatch(/^1 Écoles/);
    expect(tile(el, 'ECOLE').style.getPropertyValue('--tone')).toBe('#1b7a4b');
    expect(el.querySelector('[data-sector="CLINIC"]')).toBeNull();
    expect(text(el.querySelector('[data-testid="todo"]'))).toContain('Groupe scolaire Kipé');
  });

  it('chiffres d’ensemble : agences, guichets, administrateurs, dossiers complets', async () => {
    const { el } = await setup();
    const stats = text(el.querySelector('[data-testid="stats"]'));
    expect(stats).toContain('Agences 4');
    expect(stats).toContain('Guichets 19');
    expect(stats).toContain('Administrateurs 4');
    expect(stats).toContain('Dossiers complets 1 sur 3');
  });

  it('dossiers à compléter : les clients concernés, le nombre de pièces manquantes, un lien vers leur dossier', async () => {
    const { el } = await setup();
    const rows = [...el.querySelectorAll('[data-testid="todo"] li')];
    expect(rows.map(text)).toEqual([
      expect.stringMatching(/Hôpital de Donka.*4 pièces obligatoires manquantes/),
      expect.stringMatching(/United Bank.*6 pièces obligatoires manquantes/),
    ]);
    expect(rows[0]!.querySelector('a')!.getAttribute('href')).toBe('/clients?client=o3');
  });

  it('derniers clients créés, du plus récent au plus ancien', async () => {
    const { el } = await setup();
    const names = [...el.querySelectorAll('[data-testid="recent"] li')].map((li) => text(li.querySelector('strong')));
    expect(names).toEqual(['Hôpital de Donka', 'United Bank', 'Banque du Fleuve']);
  });

  it('aucun client : une invitation à créer le premier', async () => {
    const { el } = await setup([]);
    expect(text(el)).toContain('Aucun client pour l’instant');
    expect(el.querySelector('a[href="/clients/nouveau"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="todo"]')).toBeNull();
  });

  it('serveur central : pas de création ici, pas de suivi des dossiers (restés sur les agences)', async () => {
    const { el } = await setup(CLIENTS, 'cloud');
    expect(el.querySelector('a[href="/clients/nouveau"]')).toBeNull();
    expect(el.querySelector('[data-testid="todo"]')).toBeNull();
    expect(text(el.querySelector('[data-testid="stats"]'))).not.toContain('Dossiers');
  });
});

describe('Tableau de bord en anglais', () => {
  it('titres, secteurs fournis, comptes et dossiers en anglais', async () => {
    const p = await setup();
    TestBed.inject(I18n).use('en');
    await p.flush();
    const text = p.el.textContent!.replace(/\s+/g, ' ');
    expect(text).toContain('Dashboard');
    expect(text).toContain('Banks');
    expect(text).toContain('Hospitals');
    expect(text).toContain('3 agencies · 11 counters');
    expect(text).toContain('Files to complete');
    expect(text).toContain('required documents missing');
    expect(text).toContain('Bank · 1 agency');
  });
});
