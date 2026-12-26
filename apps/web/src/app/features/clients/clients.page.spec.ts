import type { HttpTestingController } from '@angular/common/http/testing';
import { renderPage } from '../../../testing/render-page';
import type { Client, SyncedAgency } from '../../core/models';
import { ClientsPage } from './clients.page';

const PWD = 'MotDePasse#2026';
const CLIENTS: Client[] = [
  {
    id: 'o1',
    name: 'Banque du Fleuve',
    sector: 'BANK',
    createdAt: '2026-12-20T09:00:00Z',
    admins: 1,
    agencies: [
      { id: 'a1', code: 'KALOUM', name: 'Agence de Kaloum', counters: 4 },
      { id: 'a2', code: 'MATAM', name: 'Agence de Matam', counters: 2 },
    ],
  },
  { id: 'o2', name: 'Clinique Pasteur', sector: 'CLINIC', createdAt: '2026-12-01T09:00:00Z', admins: 0, agencies: [] },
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

    it('crée un client avec sa première agence et son administrateur, puis montre les informations à transmettre', async () => {
      const p = await setup();
      const submit = () => p.button('Créer le client')!;
      expect(submit().disabled).toBe(true);
      await p.type('#c-org', '  Banque de l’Ouest ');
      await p.check('input[name=sector][value=BANK]', true);
      await p.type('#c-code', 'BOKE');
      await p.type('#c-agency', 'Agence de Boké');
      await p.type('#c-counters', '6');
      await p.type('#c-admin-name', 'Mariama Diallo');
      await p.type('#c-admin-email', 'admin@ouest.gn');
      await p.type('#c-admin-password', PWD);
      expect(submit().disabled).toBe(false);
      await p.click('Créer le client');

      const req = http.expectOne((r) => r.method === 'POST' && r.url === '/api/organizations/provision');
      expect(req.request.body).toEqual({
        organizationName: 'Banque de l’Ouest',
        sector: 'BANK',
        agencyCode: 'BOKE',
        agencyName: 'Agence de Boké',
        counterCount: 6,
        admin: { email: 'admin@ouest.gn', fullName: 'Mariama Diallo', password: PWD },
      });
      req.flush({
        organization: { id: 'o9', name: 'Banque de l’Ouest', sector: 'BANK' },
        agency: { id: 'a9', organizationId: 'o9', code: 'BOKE', name: 'Agence de Boké' },
        services: [],
        counters: [],
        admin: { id: 'u9', email: 'admin@ouest.gn', fullName: 'Mariama Diallo', roles: ['ADMIN'] },
      });
      await p.flush();
      http.expectOne('/api/organizations').flush(CLIENTS);
      await p.flush();

      const done = p.el.querySelector('[data-testid="created"]')!.textContent!.replace(/\s+/g, ' ');
      expect(done).toContain('Banque de l’Ouest');
      expect(done).toMatch(/Identifiant du client : o9/);
      expect(done).toMatch(/Identifiant de l’agence : a9/);
      expect(done).toContain('admin@ouest.gn');
      expect(done).toContain(PWD);
      // Le formulaire est vidé pour le client suivant.
      expect(p.el.querySelector<HTMLInputElement>('#c-org')!.value).toBe('');
      await p.click('J’ai noté ces informations');
      expect(p.el.querySelector('[data-testid="created"]')).toBeNull();
    });

    it('champs invalides : création impossible (mot de passe court, e-mail, guichets)', async () => {
      const p = await setup();
      await p.type('#c-org', 'Banque');
      await p.check('input[name=sector][value=BANK]', true);
      await p.type('#c-code', 'B1');
      await p.type('#c-agency', 'Agence');
      await p.type('#c-admin-name', 'A B');
      await p.type('#c-admin-email', 'admin@b.gn');
      await p.type('#c-admin-password', 'court');
      expect(p.button('Créer le client')!.disabled).toBe(true);
      await p.type('#c-admin-password', PWD);
      await p.type('#c-admin-email', 'pas-un-email');
      expect(p.button('Créer le client')!.disabled).toBe(true);
      await p.type('#c-admin-email', 'admin@b.gn');
      await p.type('#c-counters', '51');
      expect(p.button('Créer le client')!.disabled).toBe(true);
      await p.type('#c-counters', '50');
      expect(p.button('Créer le client')!.disabled).toBe(false);
    });

    it('propose un mot de passe solide pour l’administrateur', async () => {
      const p = await setup();
      await p.click('Proposer un mot de passe');
      const v = p.el.querySelector<HTMLInputElement>('#c-admin-password')!.value;
      expect(v.length).toBeGreaterThanOrEqual(14);
      await p.click('Proposer un mot de passe');
      expect(p.el.querySelector<HTMLInputElement>('#c-admin-password')!.value).not.toBe(v);
    });

    it('e-mail déjà pris : le message du serveur est affiché', async () => {
      const p = await setup();
      await p.type('#c-org', 'Banque');
      await p.check('input[name=sector][value=BANK]', true);
      await p.type('#c-code', 'B1');
      await p.type('#c-agency', 'Agence');
      await p.type('#c-admin-name', 'A B');
      await p.type('#c-admin-email', 'admin@b.gn');
      await p.type('#c-admin-password', PWD);
      await p.click('Créer le client');
      http
        .expectOne('/api/organizations/provision')
        .flush({ message: 'Un compte existe déjà avec cet e-mail' }, { status: 409, statusText: 'Conflict' });
      await p.flush();
      expect(p.el.querySelector('[role=alert]')!.textContent).toContain('Un compte existe déjà avec cet e-mail');
      expect(p.el.querySelector('[data-testid="created"]')).toBeNull();
    });

    it('ajoute une agence à un client existant', async () => {
      const p = await setup();
      const card = () => p.el.querySelector('[data-client="o1"]')!;
      await p.click('Ajouter une agence', card());
      await p.type('#a-code', 'DIXINN', card());
      await p.type('#a-name', 'Agence de Dixinn', card());
      await p.type('#a-counters', '3', card());
      await p.click('Créer l’agence', card());
      const req = http.expectOne((r) => r.method === 'POST' && r.url === '/api/organizations/o1/agencies');
      expect(req.request.body).toEqual({ agencyCode: 'DIXINN', agencyName: 'Agence de Dixinn', counterCount: 3 });
      req.flush({ agency: { id: 'a10', organizationId: 'o1', code: 'DIXINN', name: 'Agence de Dixinn' }, services: [], counters: [] });
      await p.flush();
      http.expectOne('/api/organizations').flush(CLIENTS);
      await p.flush();
      expect(p.el.textContent).toContain('Agence « Agence de Dixinn » créée');
      expect(card().querySelector('#a-code')).toBeNull();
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

      const box = p.el.querySelector('[data-testid="sync-token"]')!.textContent!;
      expect(box).toContain(`CLOUD_URL=${location.origin}`);
      expect(box).toContain('SYNC_TOKEN=jeton-secret-0123456789');
      await p.click('J’ai noté le jeton');
      expect(p.el.querySelector('[data-testid="sync-token"]')).toBeNull();
    });
  });
});
