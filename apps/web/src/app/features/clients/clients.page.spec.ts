import type { HttpTestingController } from '@angular/common/http/testing';
import { renderPage } from '../../../testing/render-page';
import type { Client, SyncedAgency } from '../../core/models';
import { ClientsPage } from './clients.page';

const CLIENTS: Client[] = [
  {
    id: 'o1',
    name: 'Banque du Fleuve',
    sector: 'BANK',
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
  { id: 'o2', name: 'Clinique Pasteur', sector: 'CLINIC', createdAt: '2026-12-01T09:00:00Z', admins: 0, agencies: [], documents: [] },
];

let http: HttpTestingController;
afterEach(() => http?.verify());

type Page = Awaited<ReturnType<typeof renderPage<ClientsPage>>>;
const BANK_REQUIRED = ['RCCM', 'NIF', 'STATUTS', 'AGREMENT_BCRG', 'ID_REPRESENTANT', 'DESIGNATION_ADMIN', 'CONTRAT'];
const pdf = (name: string) => new File(['%PDF-1.4\n%%EOF\n'], name, { type: 'application/pdf' });

/** La lecture d'un fichier choisi est asynchrone : on la laisse finir. */
async function settle(p: Page): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await new Promise((r) => setTimeout(r, 0));
    await p.flush();
  }
}

/** Choisit un fichier dans un champ, comme l'explorateur de fichiers du navigateur. */
async function choose(p: Page, selector: string, file: File, root?: ParentNode | null): Promise<void> {
  const input = (root ?? p.el).querySelector<HTMLInputElement>(selector)!;
  expect(input, selector).toBeTruthy();
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new Event('change'));
  await settle(p);
}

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

async function setup(mode: 'agency' | 'cloud' = 'agency', linked: SyncedAgency[] = [], clients: Client[] = CLIENTS) {
  const p = await renderPage(ClientsPage, { roles: ['SUPER_ADMIN'] });
  http = p.http;
  http.expectOne('/api/health').flush({ status: 'ok', database: 'up', mode, time: '2026-12-26T10:00:00Z' });
  await p.flush();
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
    });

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
      http.expectOne('/api/organizations').flush(CLIENTS);
      await p.flush();

      expect(p.toasts('success')).toEqual([
        'Client « Banque de l’Ouest » créé — Le lien de connexion et le mot de passe de son administrateur ont été envoyés ' +
          'à admin@ouest.gn. Il créera ensuite ses agences, son personnel et ses équipements.',
      ]);
      expect(p.el.textContent).not.toMatch(/Mot de passe :/);
      // Le formulaire est vidé pour le client suivant, fichiers compris.
      expect(p.el.querySelector<HTMLInputElement>('#c-org')!.value).toBe('');
      await p.check('input[name=sector][value=BANK]', true);
      expect(p.el.querySelector('[data-testid="documents"]')!.textContent).not.toContain('rccm.pdf');
    });

    it('ni mot de passe, ni agence à saisir : le client crée ses agences lui-même', async () => {
      const { el, button } = await setup();
      expect(el.querySelector('input[name=adminPassword]')).toBeNull();
      expect(button('Proposer un mot de passe')).toBeUndefined();
      expect(el.querySelector('input[name=agencyCode]')).toBeNull();
      expect(button('Ajouter une agence')).toBeUndefined();
      expect(el.querySelector('form.create')!.textContent).toMatch(/recevra par e-mail/i);
      // Client encore sans agence : on dit qui doit agir.
      expect(el.querySelector('[data-client="o2"]')!.textContent).toMatch(/l’administrateur du client les crée/i);
    });

    it('champs invalides : création impossible (nom, secteur, e-mail)', async () => {
      const p = await setup();
      await p.type('#c-org', 'B');
      await p.check('input[name=sector][value=BANK]', true);
      await p.type('#c-admin-name', 'A B');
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
      await p.type('#c-admin-name', 'A B');
      await p.type('#c-admin-email', 'admin@b.gn');
      await attach(p, BANK_REQUIRED);
      await p.click('Créer le client');
      http.expectOne('/api/organizations').flush(
        { message: 'L’e-mail n’a pas pu être envoyé à admin@b.gn (Service d’envoi injoignable) : rien n’a été créé.' },
        { status: 502, statusText: 'Bad Gateway' },
      );
      await p.flush();
      expect(p.toasts('error')).toEqual([
        'Client non créé — L’e-mail n’a pas pu être envoyé à admin@b.gn (Service d’envoi injoignable) : rien n’a été créé.',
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
