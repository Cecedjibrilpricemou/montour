import { I18n } from '../../core/i18n';
import { TestBed } from '@angular/core/testing';
import type { HttpTestingController } from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { renderPage } from '../../../testing/render-page';
import { choose, pdf } from '../../../testing/files';
import type { Client, SyncedAgency } from '../../core/models';
import { ClientsPage } from './clients.page';
import { sectorsFixture } from '../../../testing/sectors';

const CLIENTS: Client[] = [
  {
    id: 'o1',
    name: 'Banque du Fleuve',
    sector: 'BANK', brandColor: null, accentColor: null,
    createdAt: '2026-12-20T09:00:00Z',
    admins: 1,
    documents: [
      { code: 'RCCM', filename: 'rccm-2026.pdf', mime: 'application/pdf', size: 284311, uploadedAt: '2026-12-20T09:00:00Z' },
      { code: 'NIF', filename: 'nif.jpg', mime: 'image/jpeg', size: 51200, uploadedAt: '2026-12-21T09:00:00Z' },
    ],
    agencies: [
      { id: 'a1', code: 'KALOUM', name: 'Agence de Kaloum', counters: 4 },
      { id: 'a2', code: 'MATAM', name: 'Agence de Matam', counters: 2 },
    ],
  },
  { id: 'o2', name: 'Clinique Pasteur', sector: 'CLINIC', brandColor: null, accentColor: null, createdAt: '2026-12-01T09:00:00Z', admins: 0, agencies: [], documents: [] },
];

let http: HttpTestingController;
afterEach(() => http?.verify());

type Page = Awaited<ReturnType<typeof renderPage<ClientsPage>>>;

async function setup(mode: 'agency' | 'cloud' = 'agency', linked: SyncedAgency[] = [], clients: Client[] = CLIENTS) {
  const p = await renderPage(ClientsPage, { roles: ['SUPER_ADMIN'] });
  http = p.http;
  http.expectOne('/api/health').flush({ status: 'ok', database: 'up', mode, time: '2026-12-26T10:00:00Z' });
  await p.flush();
  http.expectOne('/api/sectors').flush(sectorsFixture());
  http.expectOne('/api/organizations').flush(clients);
  if (mode === 'cloud') http.expectOne('/api/sync/agencies').flush(linked);
  await p.flush();
  return p;
}

describe('Clients (super-administrateur, slide 2)', () => {
  describe('serveur d’agence', () => {
    it('liste les clients, leur secteur, leurs agences et guichets', async () => {
      const { el, row } = await setup();
      const list = el.querySelector('[data-testid="clients"]')!.textContent!;
      expect(list).toContain('Banque du Fleuve');
      expect(list).toContain('Banque');
      expect(list).toContain('Clinique Pasteur');
      expect(row('Agence de Matam')!.textContent).toContain('MATAM');
      expect(row('Agence de Kaloum')!.textContent).toContain('4');
      // Un client sans administrateur est signalé : personne ne peut s'y connecter.
      expect(list).toContain('Aucun administrateur');
      // Client encore sans agence : on dit qui doit agir.
      expect(el.querySelector('[data-client="o2"]')!.textContent).toMatch(/l’administrateur du client les crée/i);
    });

    it('la création se fait sur sa propre page', async () => {
      const { el } = await setup();
      expect(el.querySelector('#c-org')).toBeNull();
      expect(el.querySelector('a[href="/clients/nouveau"]')!.textContent).toContain('Nouveau client');
    });

    it('filtre par secteur (avec le nombre de clients de chacun), suivi par l’adresse', async () => {
      const p = await setup();
      const shown = () => [...p.el.querySelectorAll('[data-client]')].map((c) => c.getAttribute('data-client'));
      const chips = [...p.el.querySelectorAll('[data-testid="filters"] a')].map((a) => a.textContent!.replace(/\s+/g, ' ').trim());
      expect(chips).toEqual(['Tous 2', 'Banques 1', 'Hôpitaux 0', 'Cliniques 1']);
      await TestBed.inject(Router).navigateByUrl('/?secteur=CLINIC');
      await p.flush();
      expect(shown()).toEqual(['o2']);
      expect(p.el.querySelector('[data-testid="filters"] a[aria-current="page"]')!.textContent).toContain('Cliniques');
      await TestBed.inject(Router).navigateByUrl('/?secteur=HOSPITAL');
      await p.flush();
      expect(shown()).toEqual([]);
      expect(p.el.querySelector('[data-testid="clients"]')!.textContent).toContain('Aucun client dans ce secteur');
    });

    it('recherche par nom, sans tenir compte des accents ni des majuscules', async () => {
      const p = await setup();
      const shown = () => [...p.el.querySelectorAll('[data-client]')].map((c) => c.getAttribute('data-client'));
      await p.type('#c-search', 'fleuve');
      expect(shown()).toEqual(['o1']);
      await p.type('#c-search', 'CLINIQUE PASTÉUR');
      expect(shown()).toEqual(['o2']);
      await p.type('#c-search', 'introuvable');
      expect(p.el.querySelector('[data-testid="clients"]')!.textContent).toContain('Aucun client ne correspond à « introuvable »');
    });

    it('adresse ?client=… : le dossier de ce client est ouvert (lien du tableau de bord)', async () => {
      const p = await renderPage(ClientsPage, { roles: ['SUPER_ADMIN'] });
      http = p.http;
      await TestBed.inject(Router).navigateByUrl('/?client=o2');
      http.expectOne('/api/health').flush({ status: 'ok', database: 'up', mode: 'agency', time: '2026-12-26T10:00:00Z' });
      await p.flush();
      http.expectOne('/api/sectors').flush(sectorsFixture());
      http.expectOne('/api/organizations').flush(CLIENTS);
      await p.flush();
      const card = p.el.querySelector<HTMLElement>('[data-client="o2"]')!;
      expect(card.querySelector('[data-doc="RCCM"]')).not.toBeNull();
      expect(p.el.querySelector('[data-client="o1"] [data-doc="RCCM"]')).toBeNull();
    });
  });

  describe('dossier du client : pièces à fournir', () => {
    const docRow = (p: Page, code: string, root?: ParentNode) =>
      (root ?? p.el.querySelector('[data-testid="documents"]')!).querySelector<HTMLElement>(`[data-doc="${code}"]`)!;

    it('fiche client : état du dossier, fichiers déposés (voir), pièces manquantes à déposer', async () => {
      const p = await setup();
      const card = () => p.el.querySelector<HTMLElement>('[data-client="o1"]')!;
      expect(card().textContent).toContain('Dossier : 2 sur 7 pièces obligatoires');
      await p.click('Pièces du dossier', card());
      const rccm = docRow(p, 'RCCM', card());
      expect(rccm.textContent).toContain('rccm-2026.pdf');
      expect(rccm.textContent).toContain('277,6 Ko');
      expect(rccm.textContent).toContain('déposée le 20/12/2026');
      const link = rccm.querySelector<HTMLAnchorElement>('a')!;
      expect(link.getAttribute('href')).toBe('/api/organizations/o1/documents/RCCM');
      expect(link.target).toBe('_blank');
      expect(docRow(p, 'STATUTS', card()).textContent).toContain('Pas encore déposée');

      await choose(p, 'input[name=upload-o1-STATUTS]', pdf('statuts.pdf'), card());
      const req = http.expectOne((r) => r.method === 'PUT' && r.url === '/api/organizations/o1/documents/STATUTS');
      expect((req.request.body as FormData).get('file')).toBeInstanceOf(File);
      req.flush({ code: 'STATUTS', filename: 'statuts.pdf', mime: 'application/pdf', size: 15, uploadedAt: '2026-12-26T10:00:00Z' });
      await p.flush();
      expect(p.toasts('success')).toEqual(['« Statuts de la société » déposée — Dossier : 3 sur 7 pièces obligatoires.']);
      expect(card().textContent).toContain('Dossier : 3 sur 7 pièces obligatoires');
      expect(docRow(p, 'STATUTS', card()).textContent).toContain('statuts.pdf');
    });

    it('fiche client : remplacer une pièce, fichier refusé sur place, échec du serveur', async () => {
      const p = await setup();
      const card = () => p.el.querySelector<HTMLElement>('[data-client="o1"]')!;
      await p.click('Pièces du dossier', card());
      await choose(p, 'input[name=upload-o1-RCCM]', new File([new Uint8Array(6 * 1024 * 1024)], 'enorme.pdf'), card());
      http.expectNone('/api/organizations/o1/documents/RCCM');
      expect(p.toasts('warning')).toEqual([
        'Fichier refusé — « Extrait du RCCM » : fichier trop lourd : 6 Mo, 5 Mo au plus. Réduisez sa taille (numérisez en qualité standard ou compressez le PDF).',
      ]);

      await choose(p, 'input[name=upload-o1-RCCM]', pdf('rccm-2027.pdf'), card());
      http
        .expectOne((r) => r.method === 'PUT' && r.url === '/api/organizations/o1/documents/RCCM')
        .flush({ code: 'RCCM', filename: 'rccm-2027.pdf', mime: 'application/pdf', size: 15, uploadedAt: '2026-12-26T10:00:00Z' });
      await p.flush();
      expect(p.toasts('success')).toEqual(['« Extrait du RCCM » remplacée — Dossier : 2 sur 7 pièces obligatoires.']);
      expect(docRow(p, 'RCCM', card()).textContent).toContain('rccm-2027.pdf');

      await choose(p, 'input[name=upload-o1-NIF]', pdf('nif.pdf'), card());
      http.expectOne('/api/organizations/o1/documents/NIF').flush({ message: 'Client introuvable' }, { status: 404, statusText: 'Not Found' });
      await p.flush();
      expect(p.toasts('error')).toEqual(['« Attestation d’immatriculation fiscale (NIF) » non déposée — Client introuvable']);
    });

    it('fiche client : une pièce conseillée se retire, une pièce obligatoire non', async () => {
      const sites = { code: 'LISTE_SITES', filename: 'sites.pdf', mime: 'application/pdf', size: 900, uploadedAt: '2026-12-22T09:00:00Z' };
      const p = await setup('agency', [], [{ ...CLIENTS[0]!, documents: [...CLIENTS[0]!.documents, sites] }, CLIENTS[1]!]);
      const card = () => p.el.querySelector<HTMLElement>('[data-client="o1"]')!;
      await p.click('Pièces du dossier', card());
      expect(p.button('Retirer', docRow(p, 'RCCM', card()))).toBeUndefined();
      await p.click('Retirer', docRow(p, 'LISTE_SITES', card()));
      http.expectOne((r) => r.method === 'DELETE' && r.url === '/api/organizations/o1/documents/LISTE_SITES').flush(null, { status: 204, statusText: 'No Content' });
      await p.flush();
      expect(p.toasts('success')).toEqual(['« Liste des agences ou sites à équiper » retirée — Dossier : 2 sur 7 pièces obligatoires.']);
      expect(docRow(p, 'LISTE_SITES', card()).textContent).toContain('Pas encore déposée');
    });

    it('dossier complet : signalé comme tel', async () => {
      const p = await setup();
      const card = () => p.el.querySelector<HTMLElement>('[data-client="o2"]')!;
      expect(card().textContent).toContain('Dossier : 0 sur 7 pièces obligatoires');
      await p.click('Pièces du dossier', card());
      const required = ['RCCM', 'NIF', 'STATUTS', 'AUTORISATION_SANTE', 'ID_REPRESENTANT', 'DESIGNATION_ADMIN', 'CONTRAT'];
      for (const code of required) {
        await choose(p, `input[name=upload-o2-${code}]`, pdf(`${code}.pdf`), card());
        http
          .expectOne(`/api/organizations/o2/documents/${code}`)
          .flush({ code, filename: `${code}.pdf`, mime: 'application/pdf', size: 15, uploadedAt: '2026-12-26T10:00:00Z' });
        await p.flush();
      }
      expect(p.toasts('success').at(-1)).toBe('« Contrat de service signé » déposée — Dossier complet.');
      expect(card().textContent).toContain('Dossier complet');
    });
  });

  describe('serveur central', () => {
    it('pas de création de client : on relie une agence et on obtient son jeton une seule fois', async () => {
      const p = await setup('cloud', [
        { agencyId: 'a1', organizationId: 'o1', agencyName: 'Agence de Kaloum', lastSyncAt: '2026-12-26T09:41:00' },
        { agencyId: 'a7', organizationId: 'o1', agencyName: null, lastSyncAt: null },
      ]);
      expect(p.el.querySelector('#c-org')).toBeNull();
      expect(p.button('Ajouter une agence')).toBeUndefined();
      const linked = p.el.querySelector('[data-testid="linked"]')!.textContent!;
      expect(linked).toContain('Agence de Kaloum');
      expect(linked).toContain('09:41');
      expect(linked).toContain('Dernier contact');
      // Dans le cloud, les administrateurs de l'agence n'y ont pas de compte.
      expect(p.el.querySelector('[data-client="o2"]')!.textContent).toContain('Aucun compte sur le serveur central');
      expect(linked).toContain('En attente du premier envoi');

      const uuid = (n: string) => `01a2b1aa-6cf7-7572-a879-f01a6b85e1${n}`;
      expect(p.button('Délivrer le jeton')!.disabled).toBe(true);
      await p.type('#l-org', uuid('3d'));
      await p.type('#l-agency', 'pas-un-identifiant');
      expect(p.button('Délivrer le jeton')!.disabled).toBe(true);
      await p.type('#l-agency', uuid('4e'));
      await p.click('Délivrer le jeton');
      const req = http.expectOne((r) => r.method === 'POST' && r.url === '/api/sync/credentials');
      expect(req.request.body).toEqual({ organizationId: uuid('3d'), agencyId: uuid('4e') });
      req.flush({ token: 'jeton-secret-0123456789' });
      await p.flush();
      http.expectOne('/api/sectors').flush(sectorsFixture());
      http.expectOne('/api/organizations').flush(CLIENTS);
      http.expectOne('/api/sync/agencies').flush([]);
      await p.flush();

      expect(p.toasts('success')).toEqual(['Jeton de l’agence délivré — Notez-le maintenant : il ne sera plus affiché.']);
      const box = p.el.querySelector('[data-testid="sync-token"]')!.textContent!;
      expect(box).toContain(`CLOUD_URL=${location.origin}`);
      expect(box).toContain('SYNC_TOKEN=jeton-secret-0123456789');
      await p.click('J’ai noté le jeton');
      expect(p.el.querySelector('[data-testid="sync-token"]')).toBeNull();
    });
  });
});

describe('Clients en anglais', () => {
  it('liste, filtres et dossier en anglais', async () => {
    const p = await setup();
    TestBed.inject(I18n).use('en');
    await p.flush();
    const text = p.el.textContent!.replace(/\s+/g, ' ');
    expect(text).toContain('Agency server');
    expect(text).toContain('All');
    expect(text).toContain('Banks');
    expect(text).toContain('client since');
    expect(text).toContain('File documents');
    expect(p.el.querySelector<HTMLInputElement>('#c-search')!.placeholder).toBe('Search for a client');
  });
});
