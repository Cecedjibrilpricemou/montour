import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { HttpTestingController } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { renderPage } from '../../../testing/render-page';
import { choose, pdf } from '../../../testing/files';
import { NewClientPage } from './new-client.page';
import type { Sector } from '../../core/models';
import { ECOLE, sectorsFixture } from '../../../testing/sectors';

@Component({ template: 'liste' })
class Blank {}

let http: HttpTestingController;
afterEach(() => http?.verify());

type Page = Awaited<ReturnType<typeof renderPage<NewClientPage>>>;
const BANK_REQUIRED = ['RCCM', 'NIF', 'STATUTS', 'AGREMENT_BCRG', 'ID_REPRESENTANT', 'DESIGNATION_ADMIN', 'CONTRAT'];

async function fillClient(p: Page): Promise<void> {
  await p.type('#c-org', '  Banque de l’Ouest ');
  await p.check('input[name=sector][value=BANK]', true);
  await p.type('#c-admin-name', 'Mariama Diallo');
  await p.type('#c-admin-email', 'admin@ouest.gn');
}

async function attach(p: Page, codes: string[]): Promise<void> {
  for (const code of codes) await choose(p, `input[name=file-${code}]`, pdf(`${code.toLowerCase()}.pdf`));
}

const CREATED = {
  organization: { id: 'o9', name: 'Banque de l’Ouest', sector: 'BANK' },
  admin: { id: 'u9', email: 'admin@ouest.gn', fullName: 'Mariama Diallo', roles: ['ADMIN'] },
  documents: [],
  accessSentTo: 'admin@ouest.gn',
};

async function setup(mode: 'agency' | 'cloud' = 'agency', sectors: Sector[] = sectorsFixture()) {
  const p = await renderPage(NewClientPage, { roles: ['SUPER_ADMIN'], providers: [provideRouter([{ path: 'clients', component: Blank }])] });
  http = p.http;
  http.expectOne('/api/health').flush({ status: 'ok', database: 'up', mode, time: '2026-12-26T10:00:00Z' });
  await p.flush();
  http.expectOne('/api/sectors').flush(sectors);
  await p.flush();
  return p;
}

describe('Nouveau client (super-administrateur, slide 2)', () => {
  describe('secteurs et couleurs', () => {
    it('propose les secteurs actifs, dont ceux ajoutés par l’éditeur (école) avec leurs services et leurs pièces', async () => {
      const p = await setup('agency', [...sectorsFixture({ CLINIC: { active: false } }), ECOLE]);
      const choices = [...p.el.querySelectorAll<HTMLInputElement>('input[name=sector]')].map((i) => i.value);
      expect(choices).toEqual(['BANK', 'HOSPITAL', 'ECOLE']);
      await p.check('input[name=sector][value=ECOLE]', true);
      expect(p.el.querySelector('[data-testid="template"]')!.textContent).toContain('Paiement des frais');
      expect(p.el.querySelector('[data-doc="AUTORISATION_D_OUVERTURE"]')!.textContent).toContain('Obligatoire');
    });

    it('couleurs de la charte envoyées avec le client ; aperçu lisible', async () => {
      const p = await setup();
      await fillClient(p);
      await p.type('#c-brand-brand', 'C8102E');
      await p.type('#c-brand-accent', '#ffffff');
      const preview = p.el.querySelector<HTMLElement>('[data-testid="brand-preview"]')!;
      expect(preview.style.getPropertyValue('--b')).toBe('#c8102e');
      expect(preview.style.getPropertyValue('--bi')).toBe('#ffffff');
      await attach(p, BANK_REQUIRED);
      await p.click('Créer le client');
      const req = http.expectOne((r) => r.method === 'POST' && r.url === '/api/organizations');
      expect((req.request.body as FormData).get('brandColor')).toBe('#c8102e');
      expect((req.request.body as FormData).get('accentColor')).toBe('#ffffff');
      req.flush(CREATED);
      await p.flush();
      http.match('/api/sectors').forEach((r) => r.flush(sectorsFixture()));
      http.match('/api/organizations').forEach((r) => r.flush([]));
      await p.flush();
    });

    it('code de couleur incomplet : la création attend, avec la raison', async () => {
      const p = await setup();
      await fillClient(p);
      await attach(p, BANK_REQUIRED);
      await p.type('#c-brand-brand', '#c81');
      expect(p.button('Créer le client')!.disabled).toBe(true);
      expect(p.el.querySelector('.submit-bar')!.textContent).toMatch(/Corrigez le code de couleur/);
      await p.type('#c-brand-brand', '');
      expect(p.button('Créer le client')!.disabled).toBe(false);
    });
  });

  describe('compte et administrateur', () => {
    it('le secteur choisi montre les services qui seront créés', async () => {
      const p = await setup();
      const preview = () => p.el.querySelector('[data-testid="template"]')?.textContent ?? '';
      expect(preview()).toBe('');
      await p.check('input[name=sector][value=HOSPITAL]', true);
      expect(preview()).toContain('Urgences');
      expect(preview()).toContain('Pharmacie');
      await p.check('input[name=sector][value=BANK]', true);
      expect(preview()).toContain('Ouverture de compte');
    });

    it('crée le compte du client, son administrateur et son dossier ; l’accès part par e-mail, aucun mot de passe affiché', async () => {
      const p = await setup();
      const submit = () => p.button('Créer le client')!;
      expect(submit().disabled).toBe(true);
      await fillClient(p);
      // Champs remplis, mais pièces obligatoires pas encore jointes : toujours bloqué.
      expect(submit().disabled).toBe(true);
      await attach(p, BANK_REQUIRED);
      await choose(p, 'input[name=file-LISTE_SITES]', new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1])], 'sites.png'));
      expect(submit().disabled).toBe(false);
      await p.click('Créer le client');

      const req = http.expectOne((r) => r.method === 'POST' && r.url === '/api/organizations');
      const body = req.request.body as FormData;
      expect(body).toBeInstanceOf(FormData);
      expect(body.get('organizationName')).toBe('Banque de l’Ouest');
      expect(body.get('sector')).toBe('BANK');
      expect(body.get('admin[email]')).toBe('admin@ouest.gn');
      expect(body.get('admin[fullName]')).toBe('Mariama Diallo');
      const files = [...body.entries()].filter(([, v]) => v instanceof File);
      expect(files.map(([k]) => k)).toEqual([...BANK_REQUIRED, 'LISTE_SITES']);
      expect((body.get('RCCM') as File).name).toBe('rccm.pdf');
      req.flush(CREATED);
      await p.flush();
      http.expectOne('/api/organizations').flush([]);
      await p.flush();
      await p.flush();

      expect(p.toasts('success')).toEqual([
        'Client « Banque de l’Ouest » créé — Le lien de connexion et le mot de passe de son administrateur ont été envoyés ' +
          'à admin@ouest.gn. Il créera ensuite ses agences, son personnel et ses équipements.',
      ]);
      expect(p.el.textContent).not.toMatch(/Mot de passe :/);
      // On arrive sur la liste, le dossier du nouveau client ouvert.
      expect(TestBed.inject(Router).url).toBe('/clients?client=o9');
    });

    it('ni mot de passe, ni agence à saisir : le client crée ses agences lui-même', async () => {
      const { el, button } = await setup();
      expect(el.querySelector('input[name=adminPassword]')).toBeNull();
      expect(button('Proposer un mot de passe')).toBeUndefined();
      expect(el.querySelector('input[name=agencyCode]')).toBeNull();
      expect(button('Ajouter une agence')).toBeUndefined();
      expect(el.querySelector('form.create')!.textContent).toMatch(/recevra par e-mail/i);
    });

    it('champs invalides : création impossible (nom, secteur, e-mail)', async () => {
      const p = await setup();
      await p.type('#c-org', 'B');
      await p.check('input[name=sector][value=BANK]', true);
      await p.type('#c-admin-name', 'Awa Bah');
      await p.type('#c-admin-email', 'admin@b.gn');
      await attach(p, BANK_REQUIRED);
      expect(p.button('Créer le client')!.disabled).toBe(true);
      await p.type('#c-org', 'Banque');
      await p.type('#c-admin-email', 'pas-un-email');
      expect(p.button('Créer le client')!.disabled).toBe(true);
      await p.type('#c-admin-email', 'admin@b.gn');
      expect(p.button('Créer le client')!.disabled).toBe(false);
    });

    it('e-mail déjà pris ou impossible à envoyer : le message du serveur est affiché', async () => {
      const p = await setup();
      await p.type('#c-org', 'Banque');
      await p.check('input[name=sector][value=BANK]', true);
      await p.type('#c-admin-name', 'Awa Bah');
      await p.type('#c-admin-email', 'admin@b.gn');
      await attach(p, BANK_REQUIRED);
      await p.click('Créer le client');
      http.expectOne('/api/organizations').flush(
        { message: 'L’e-mail n’a pas pu être envoyé à admin@b.gn : rien n’a été créé.' },
        { status: 502, statusText: 'Bad Gateway' },
      );
      await p.flush();
      expect(p.toasts('error')).toEqual([
        'Client non créé — L’e-mail n’a pas pu être envoyé à admin@b.gn : rien n’a été créé.',
      ]);
      expect(p.toasts('success')).toEqual([]);
      // Saisie et fichiers gardés : on corrige et on réessaie.
      expect(p.el.querySelector<HTMLInputElement>('#c-admin-email')!.value).toBe('admin@b.gn');
      expect(p.el.querySelector('[data-testid="documents"]')!.textContent).toContain('rccm.pdf');
    });
  });

  describe('dossier du client : pièces à fournir', () => {
    const docs = (el: HTMLElement) =>
      [...el.querySelectorAll('[data-testid="documents"] li')].map((li) => li.textContent!.replace(/\s+/g, ' ').trim());
    const missing = (p: Page) => p.el.querySelector('[data-testid="missing"]')?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    const docRow = (p: Page, code: string, root?: ParentNode) =>
      (root ?? p.el.querySelector('[data-testid="documents"]')!).querySelector<HTMLElement>(`[data-doc="${code}"]`)!;

    it('le secteur choisi propose ses pièces : obligatoires ou conseillées, avec la précision attendue et les formats acceptés', async () => {
      const p = await setup();
      expect(p.el.querySelector('[data-testid="documents"]')).toBeNull();
      await p.check('input[name=sector][value=BANK]', true);
      const bank = docs(p.el);
      expect(bank.some((d) => d.includes('Agrément de la Banque centrale (BCRG)') && d.includes('Obligatoire'))).toBe(true);
      expect(bank.some((d) => d.includes('Extrait du RCCM') && d.includes('moins de 3 mois'))).toBe(true);
      expect(bank.some((d) => d.includes('Liste des agences ou sites à équiper') && d.includes('Conseillé'))).toBe(true);
      expect(p.el.querySelector('[data-testid="documents"]')!.textContent).toMatch(/PDF, JPEG ou PNG, 5 Mo au plus/);
      const input = p.el.querySelector<HTMLInputElement>('input[name=file-RCCM]')!;
      expect(input.type).toBe('file');
      expect(input.accept).toContain('.pdf');
      await p.check('input[name=sector][value=CLINIC]', true);
      const clinic = docs(p.el);
      expect(clinic.some((d) => d.includes('Autorisation d’ouverture et d’exploitation'))).toBe(true);
      expect(clinic.some((d) => d.includes('BCRG'))).toBe(false);
    });

    it('création bloquée tant qu’une pièce obligatoire manque : le message dit lesquelles', async () => {
      const p = await setup();
      await fillClient(p);
      expect(missing(p)).toContain('Joignez encore 7 pièces obligatoires pour créer le client');
      expect(missing(p)).toContain('Extrait du RCCM');
      await attach(p, BANK_REQUIRED.filter((c) => c !== 'CONTRAT'));
      expect(missing(p)).toBe('Joignez encore 1 pièce obligatoire pour créer le client : Contrat de service signé.');
      expect(p.button('Créer le client')!.disabled).toBe(true);
      expect(p.el.querySelector('[data-testid="documents"]')!.textContent).toContain('6 sur 7 pièces obligatoires jointes');
      await attach(p, ['CONTRAT']);
      expect(missing(p)).toBe('');
      expect(p.el.querySelector('[data-testid="documents"]')!.textContent).toContain('Toutes les pièces obligatoires sont jointes');
      expect(p.button('Créer le client')!.disabled).toBe(false);
    });

    it('fichier choisi : nom et taille affichés ; on peut le retirer', async () => {
      const p = await setup();
      await fillClient(p);
      await attach(p, ['RCCM']);
      expect(docRow(p, 'RCCM').textContent).toContain('rccm.pdf');
      expect(docRow(p, 'RCCM').textContent).toMatch(/\d+ octets/);
      await p.click('Retirer', docRow(p, 'RCCM'));
      expect(docRow(p, 'RCCM').textContent).not.toContain('rccm.pdf');
      expect(missing(p)).toContain('7 pièces obligatoires');
    });

    it('fichier trop lourd, vide ou d’un autre format : refusé sur place, avec la raison ; rien n’est envoyé', async () => {
      const p = await setup();
      await fillClient(p);
      await choose(p, 'input[name=file-STATUTS]', new File([new Uint8Array(Math.round(5.5 * 1024 * 1024))], 'statuts.pdf'));
      expect(docRow(p, 'STATUTS').querySelector('[role=alert]')!.textContent).toMatch(/trop lourd : 5,5 Mo, 5 Mo au plus/i);
      expect(docRow(p, 'STATUTS').textContent).not.toContain('statuts.pdf ·');

      await choose(p, 'input[name=file-NIF]', new File(['PK\u0003\u0004 word'], 'nif.pdf'));
      expect(docRow(p, 'NIF').querySelector('[role=alert]')!.textContent).toMatch(/ni un PDF ni une image JPEG ou PNG/);

      await choose(p, 'input[name=file-RCCM]', new File([], 'vide.pdf'));
      expect(docRow(p, 'RCCM').querySelector('[role=alert]')!.textContent).toMatch(/vide/);

      // Un bon fichier efface le message.
      await choose(p, 'input[name=file-RCCM]', pdf('rccm.pdf'));
      expect(docRow(p, 'RCCM').querySelector('[role=alert]')).toBeNull();
      expect(missing(p)).toContain('6 pièces obligatoires');
    });

    it('refus du serveur (dossier incomplet, fichier trop lourd…) : son message est affiché, la saisie gardée', async () => {
      const p = await setup();
      await fillClient(p);
      await attach(p, BANK_REQUIRED);
      await p.click('Créer le client');
      http.expectOne('/api/organizations').flush(
        { message: '« Statuts de la société » : le fichier dépasse la taille maximale de 5 Mo.' },
        { status: 413, statusText: 'Payload Too Large' },
      );
      await p.flush();
      expect(p.toasts('error')).toEqual(['Client non créé — « Statuts de la société » : le fichier dépasse la taille maximale de 5 Mo.']);
      expect(docRow(p, 'STATUTS').textContent).toContain('statuts.pdf');
    });
  });

  it('serveur central : pas de création ici, on renvoie vers le serveur de l’agence', async () => {
    const { el } = await setup('cloud');
    expect(el.querySelector('#c-org')).toBeNull();
    expect(el.textContent).toMatch(/se créent sur le serveur de l’agence/);
  });
});
