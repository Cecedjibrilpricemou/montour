import { TestBed } from '@angular/core/testing';
import { I18n } from '../../core/i18n';
import type { HttpTestingController } from '@angular/common/http/testing';
import { renderPage } from '../../../testing/render-page';
import { ECOLE, sectorsFixture } from '../../../testing/sectors';
import type { Sector } from '../../core/models';
import { SectorsPage } from './sectors.page';

let http: HttpTestingController;
afterEach(() => http?.verify());

async function setup(sectors: Sector[] = sectorsFixture({ BANK: { clients: 2 } })) {
  const p = await renderPage(SectorsPage, { roles: ['SUPER_ADMIN'] });
  http = p.http;
  http.expectOne('/api/sectors').flush(sectors);
  await p.flush();
  return p;
}
const text = (e: Element | null | undefined) => e?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const card = (el: HTMLElement, code: string) => el.querySelector<HTMLElement>(`[data-sector="${code}"]`);
const editor = (el: HTMLElement) => el.querySelector<HTMLElement>('[data-testid="sector-editor"]');

describe('Paramètres → Secteurs d’activité', () => {
  it('chaque secteur : services, pièces, clients ; un secteur fourni ne se supprime pas', async () => {
    const { el, button } = await setup([...sectorsFixture({ BANK: { clients: 2 } }), ECOLE]);
    expect(text(card(el, 'BANK'))).toContain('Banques');
    expect(text(card(el, 'BANK'))).toContain('4 services');
    expect(text(card(el, 'BANK'))).toContain('7 pièces obligatoires');
    expect(text(card(el, 'BANK'))).toContain('2 clients');
    expect(text(card(el, 'BANK'))).toContain('Fourni avec la plateforme');
    expect(button('Supprimer', card(el, 'BANK'))).toBeUndefined();
    expect(button('Supprimer', card(el, 'ECOLE'))).toBeDefined();
  });

  it('ajouter une école : nom, pluriel proposé, pictogramme, couleur, services et pièces', async () => {
    const p = await setup();
    await p.click('Nouveau secteur');
    const ed = editor(p.el)!;
    await p.type('#s-label', 'École', ed);
    expect((ed.querySelector('#s-plural') as HTMLInputElement).value).toBe('Écoles');
    await p.check('input[name="s-icon"][value="school"]', true, ed);
    await p.type('#s-color', '#1b7a4b', ed);
    await p.type('[data-svc="0"] [name="svc-prefix"]', 'I', ed);
    await p.type('[data-svc="0"] [name="svc-name"]', 'Inscription', ed);
    await p.click('Ajouter un service', ed);
    await p.type('[data-svc="1"] [name="svc-prefix"]', 'f', ed);
    await p.type('[data-svc="1"] [name="svc-name"]', 'Paiement des frais', ed);
    await p.type('[data-svc="1"] [name="svc-icon"]', 'cash', ed);
    await p.click('Ajouter une pièce', ed);
    await p.type('[data-doc="0"] [name="doc-label"]', 'Autorisation d’ouverture', ed);
    await p.check('[data-doc="0"] [name="doc-required"]', true, ed);
    await p.click('Créer le secteur', ed);

    const req = http.expectOne('/api/sectors');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toMatchObject({
      label: 'École',
      plural: 'Écoles',
      icon: 'school',
      color: '#1b7a4b',
      services: [
        { prefix: 'I', name: 'Inscription' },
        { prefix: 'F', name: 'Paiement des frais', icon: 'cash' },
      ],
      documents: [{ label: 'Autorisation d’ouverture', required: true }],
      multiStepJourney: false,
    });
    req.flush(ECOLE);
    await p.flush();
    expect(editor(p.el)).toBeNull();
    expect(card(p.el, 'ECOLE')).not.toBeNull();
    expect(p.toasts('success')[0]).toMatch(/Secteur « École » ajouté/);
  });

  it('saisie incomplète : le bouton attend et dit ce qui manque', async () => {
    const p = await setup();
    await p.click('Nouveau secteur');
    const ed = editor(p.el)!;
    await p.type('#s-label', 'Mairie', ed);
    await p.type('[data-svc="0"] [name="svc-prefix"]', 'E', ed);
    await p.type('[data-svc="0"] [name="svc-name"]', 'État civil', ed);
    await p.click('Ajouter un service', ed);
    await p.type('[data-svc="1"] [name="svc-prefix"]', 'E', ed);
    await p.type('[data-svc="1"] [name="svc-name"]', 'Légalisation', ed);
    expect(p.button('Créer le secteur', ed)!.disabled).toBe(true);
    expect(text(ed.querySelector('[data-testid="sector-problem"]'))).toMatch(/lettre E .*deux services/i);
  });

  it('modifier la banque : une pièce ajoutée, les codes des pièces existantes gardés', async () => {
    const p = await setup();
    await p.click('Modifier', card(p.el, 'BANK'));
    const ed = editor(p.el)!;
    expect((ed.querySelector('#s-label') as HTMLInputElement).value).toBe('Banque');
    await p.click('Ajouter une pièce', ed);
    const last = ed.querySelectorAll('[data-doc]').length - 1;
    await p.type(`[data-doc="${last}"] [name="doc-label"]`, 'Attestation d’assurance', ed);
    await p.click('Enregistrer', ed);
    const req = http.expectOne('/api/sectors/BANK');
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body.documents[0]).toMatchObject({ code: 'RCCM', label: 'Extrait du RCCM' });
    expect(req.request.body.documents.at(-1)).toEqual({ label: 'Attestation d’assurance', hint: '', required: false });
    req.flush(sectorsFixture()[0]);
    await p.flush();
    expect(p.toasts('success')[0]).toMatch(/Secteur « Banque » enregistré/);
  });

  it('désactiver : plus proposé aux nouveaux clients, ses clients le gardent', async () => {
    const p = await setup();
    await p.click('Désactiver', card(p.el, 'BANK'));
    const req = http.expectOne('/api/sectors/BANK');
    expect(req.request.body).toEqual({ active: false });
    req.flush({ ...sectorsFixture({ BANK: { clients: 2 } })[0], active: false });
    await p.flush();
    expect(text(card(p.el, 'BANK'))).toContain('Désactivé');
    expect(p.toasts('success')[0]).toMatch(/« Banque » n’est plus proposé — Ses 2 clients le gardent/);
  });

  it('supprimer un secteur ajouté sans client, après confirmation', async () => {
    const p = await setup([...sectorsFixture(), ECOLE]);
    await p.click('Supprimer', card(p.el, 'ECOLE'));
    await p.click('Confirmer la suppression', card(p.el, 'ECOLE'));
    http.expectOne((r) => r.method === 'DELETE' && r.url === '/api/sectors/ECOLE').flush(null);
    await p.flush();
    expect(card(p.el, 'ECOLE')).toBeNull();
    expect(p.toasts('success')[0]).toMatch(/Secteur « École » supprimé/);
  });
});

describe('Secteurs en anglais', () => {
  it('fiches et formulaire en anglais', async () => {
    const p = await setup();
    TestBed.inject(I18n).use('en');
    await p.flush();
    expect(text(card(p.el, 'BANK'))).toContain('4 services');
    expect(text(card(p.el, 'BANK'))).toContain('7 required documents');
    expect(text(card(p.el, 'BANK'))).toContain('2 clients');
    expect(text(card(p.el, 'BANK'))).toContain('Provided with the platform');
    await p.click('New sector');
    const ed = editor(p.el)!;
    expect(text(ed)).toContain('Enter the sector name');
    expect(text(ed)).toContain('Elderly person');
  });
});
