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
      { code: 'RCCM', receivedAt: '2026-12-20T09:00:00Z' },
      { code: 'NIF', receivedAt: '2026-12-21T09:00:00Z' },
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

async function setup(mode: 'agency' | 'cloud' = 'agency', linked: SyncedAgency[] = []) {
  const p = await renderPage(ClientsPage, { roles: ['SUPER_ADMIN'] });
  http = p.http;
  http.expectOne('/api/health').flush({ status: 'ok', database: 'up', mode, time: '2026-12-26T10:00:00Z' });
  await p.flush();
  http.expectOne('/api/organizations').flush(CLIENTS);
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

    it('crée le compte du client et son administrateur ; l’accès part par e-mail, aucun mot de passe affiché', async () => {
      const p = await setup();
      const submit = () => p.button('Créer le client')!;
      expect(submit().disabled).toBe(true);
      await p.type('#c-org', '  Banque de l’Ouest ');
      await p.check('input[name=sector][value=BANK]', true);
      await p.type('#c-admin-name', 'Mariama Diallo');
      await p.type('#c-admin-email', 'admin@ouest.gn');
      expect(submit().disabled).toBe(false);
      await p.click('Créer le client');

      const req = http.expectOne((r) => r.method === 'POST' && r.url === '/api/organizations');
      expect(req.request.body).toEqual({
        organizationName: 'Banque de l’Ouest',
        sector: 'BANK',
        admin: { email: 'admin@ouest.gn', fullName: 'Mariama Diallo' },
        documents: [],
      });
      req.flush({
        organization: { id: 'o9', name: 'Banque de l’Ouest', sector: 'BANK' },
        admin: { id: 'u9', email: 'admin@ouest.gn', fullName: 'Mariama Diallo', roles: ['ADMIN'] },
        accessSentTo: 'admin@ouest.gn',
      });
      await p.flush();
      http.expectOne('/api/organizations').flush(CLIENTS);
      await p.flush();

      expect(p.toasts('success')).toEqual([
        'Client « Banque de l’Ouest » créé — Le lien de connexion et le mot de passe de son administrateur ont été envoyés ' +
          'à admin@ouest.gn. Il créera ensuite ses agences, son personnel et ses équipements.',
      ]);
      expect(p.el.textContent).not.toMatch(/Mot de passe :/);
      // Le formulaire est vidé pour le client suivant.
      expect(p.el.querySelector<HTMLInputElement>('#c-org')!.value).toBe('');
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
      // Saisie gardée : on corrige et on réessaie.
      expect(p.el.querySelector<HTMLInputElement>('#c-admin-email')!.value).toBe('admin@b.gn');
    });
  });

  describe('dossier du client : pièces à fournir', () => {
    const docs = (el: HTMLElement) =>
      [...el.querySelectorAll('[data-testid="documents"] li')].map((li) => li.textContent!.replace(/\s+/g, ' ').trim());

    it('le secteur choisi propose ses pièces : obligatoires ou conseillées, avec la précision attendue', async () => {
      const p = await setup();
      expect(p.el.querySelector('[data-testid="documents"]')).toBeNull();
      await p.check('input[name=sector][value=BANK]', true);
      const bank = docs(p.el);
      expect(bank.some((d) => d.includes('Agrément de la Banque centrale (BCRG)') && d.includes('Obligatoire'))).toBe(true);
      expect(bank.some((d) => d.includes('Extrait du RCCM') && d.includes('moins de 3 mois'))).toBe(true);
      expect(bank.some((d) => d.includes('Liste des agences ou sites à équiper') && d.includes('Conseillé'))).toBe(true);
      await p.check('input[name=sector][value=CLINIC]', true);
      const clinic = docs(p.el);
      expect(clinic.some((d) => d.includes('Autorisation d’ouverture et d’exploitation'))).toBe(true);
      expect(clinic.some((d) => d.includes('BCRG'))).toBe(false);
    });

    it('pièces cochées envoyées avec le client ; dossier incomplet signalé', async () => {
      const p = await setup();
      await p.type('#c-org', 'Banque de l’Ouest');
      await p.check('input[name=sector][value=BANK]', true);
      await p.check('input[name=doc][value=RCCM]', true);
      await p.check('input[name=doc][value=CONTRAT]', true);
      await p.type('#c-admin-name', 'Mariama Diallo');
      await p.type('#c-admin-email', 'admin@ouest.gn');
      expect(p.el.querySelector('[data-testid="documents"]')!.textContent).toContain('2 sur 7 pièces obligatoires reçues');
      await p.click('Créer le client');
      const req = http.expectOne((r) => r.method === 'POST' && r.url === '/api/organizations');
      expect(req.request.body.documents).toEqual(['RCCM', 'CONTRAT']);
      req.flush({
        organization: { id: 'o9', name: 'Banque de l’Ouest', sector: 'BANK' },
        admin: { id: 'u9', email: 'admin@ouest.gn', fullName: 'Mariama Diallo', roles: ['ADMIN'] },
        accessSentTo: 'admin@ouest.gn',
      });
      await p.flush();
      http.expectOne('/api/organizations').flush(CLIENTS);
      await p.flush();
      expect(p.toasts('warning')).toEqual([
        'Dossier de « Banque de l’Ouest » incomplet — 5 pièces obligatoires à recevoir. Cochez-les sur sa fiche à leur arrivée.',
      ]);
    });

    it('fiche client : état du dossier, pièces à cocher à leur arrivée, enregistrement', async () => {
      const p = await setup();
      const card = () => p.el.querySelector<HTMLElement>('[data-client="o1"]')!;
      expect(card().textContent).toContain('Dossier : 2 sur 7 pièces obligatoires');
      await p.click('Pièces du dossier', card());
      const rccm = card().querySelector<HTMLInputElement>('input[name=doc-o1][value=RCCM]')!;
      expect(rccm.checked).toBe(true);
      expect(card().textContent).toContain('reçu le 20/12/2026');
      await p.check('input[name=doc-o1][value=STATUTS]', true, card());
      await p.click('Enregistrer le dossier', card());
      const req = http.expectOne((r) => r.method === 'PUT' && r.url === '/api/organizations/o1/documents');
      expect(req.request.body).toEqual({ received: ['RCCM', 'NIF', 'STATUTS'] });
      req.flush({
        documents: [
          { code: 'RCCM', receivedAt: '2026-12-20T09:00:00Z' },
          { code: 'NIF', receivedAt: '2026-12-21T09:00:00Z' },
          { code: 'STATUTS', receivedAt: '2026-12-26T10:00:00Z' },
        ],
      });
      await p.flush();
      expect(p.toasts('success')).toEqual(['Dossier de « Banque du Fleuve » enregistré — 3 sur 7 pièces obligatoires reçues.']);
      expect(card().textContent).toContain('Dossier : 3 sur 7 pièces obligatoires');
    });

    it('dossier complet : signalé comme tel', async () => {
      const p = await setup();
      await p.click('Pièces du dossier', p.el.querySelector('[data-client="o2"]'));
      const card = p.el.querySelector<HTMLElement>('[data-client="o2"]')!;
      for (const box of card.querySelectorAll<HTMLInputElement>('input[name=doc-o2][data-required=true]')) box.click();
      await p.flush();
      await p.click('Enregistrer le dossier', card);
      const req = http.expectOne('/api/organizations/o2/documents');
      req.flush({ documents: (req.request.body.received as string[]).map((code) => ({ code, receivedAt: '2026-12-26T10:00:00Z' })) });
      await p.flush();
      expect(p.toasts('success')).toEqual(['Dossier de « Clinique Pasteur » enregistré — Dossier complet : toutes les pièces obligatoires sont reçues.']);
      expect(card.textContent).toContain('Dossier complet');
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
