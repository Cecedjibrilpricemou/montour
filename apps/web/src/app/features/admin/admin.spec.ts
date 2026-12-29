import { renderPage } from '../../../testing/render-page';
import { AdminPage } from './admin.page';
import { AdminUsers } from './admin-users';
import { AdminServices } from './admin-services';
import { AdminCounters } from './admin-counters';
import { AdminReasons } from './admin-reasons';
import { AdminDevices } from './admin-devices';
import { AGENCY, COUNTERS, SERVICES, svc, user } from './admin-fixtures';
import type { HttpTestingController } from '@angular/common/http/testing';
import { PHOTO_RESIZER } from '../../ui/photo';
import { TestBed } from '@angular/core/testing';
import { I18n } from '../../core/i18n';

let http: HttpTestingController;
afterEach(() => http?.verify());

describe('Administration (slides 6 et 11)', () => {
  describe('Utilisateurs', () => {
    const USERS = [
      user('u2', 'Mamadou Camara'),
      user('u3', 'Aïssatou Bah', { roles: ['SUPERVISOR'] }),
      user('u4', 'Autre agence', { agencyId: 'a9' }),
      user('u-admin', 'Kadiatou Barry', { roles: ['ADMIN'], agencyId: null }),
    ];
    const setup = async () => {
      const p = await renderPage(AdminUsers, { inputs: { agency: AGENCY } });
      http = p.http;
      http.expectOne('/api/users').flush(USERS);
      await p.flush();
      return p;
    };

    it("liste le personnel de l'agence et les comptes du client, avec leurs rôles", async () => {
      const { el } = await setup();
      const text = el.textContent!;
      expect(text).toContain('Mamadou Camara');
      expect(text).toContain('Chef d’agence');
      expect(text).toContain('Toutes les agences');
      expect(text).not.toContain('Autre agence');
    });

    it("crée un agent dans l'agence : aucun mot de passe à saisir, l'accès part par e-mail", async () => {
      const p = await setup();
      await p.click('Ajouter un utilisateur');
      expect(p.el.querySelector('#u-password')).toBeNull();
      expect(p.el.querySelector('form.form')!.textContent).toMatch(/recevra par e-mail/i);
      await p.type('#u-email', 'mariama@banque.demo');
      await p.type('#u-name', 'Mariama Diallo');
      await p.check('input[name=role][value=AGENT]', true);
      await p.click('Créer le compte');
      const req = http.expectOne((r) => r.method === 'POST' && r.url === '/api/users');
      expect(req.request.body).toEqual({
        email: 'mariama@banque.demo',
        fullName: 'Mariama Diallo',
        roles: ['AGENT'],
        agencyId: 'a1',
      });
      req.flush({ ...user('u5', 'Mariama Diallo'), accessSentTo: 'mariama@banque.demo' });
      await p.flush();
      expect(p.el.textContent).toContain('Mariama Diallo');
      expect(p.toasts('success')).toEqual([
        'Compte créé pour Mariama Diallo — Son lien de connexion et son mot de passe ont été envoyés à mariama@banque.demo.',
      ]);
    });

    it('création refusée par le serveur : notification d’erreur, formulaire gardé', async () => {
      const p = await setup();
      await p.click('Ajouter un utilisateur');
      await p.type('#u-email', 'pris@banque.demo');
      await p.type('#u-name', 'Déjà Là');
      await p.check('input[name=role][value=AGENT]', true);
      await p.click('Créer le compte');
      http.expectOne('/api/users').flush({ message: 'Un compte existe déjà avec cet e-mail' }, { status: 409, statusText: 'Conflict' });
      await p.flush();
      expect(p.toasts('error')).toEqual(['Compte non créé — Un compte existe déjà avec cet e-mail']);
      expect(p.el.querySelector<HTMLInputElement>('#u-email')!.value).toBe('pris@banque.demo');
    });

    it('e-mail invalide, nom incomplet ou aucun rôle : création impossible, message sous le champ', async () => {
      const p = await setup();
      await p.click('Ajouter un utilisateur');
      await p.type('#u-email', 'pas-un-email');
      await p.type('#u-name', 'Xavier');
      await p.check('input[name=role][value=AGENT]', true);
      expect(p.button('Créer le compte')!.disabled).toBe(true);
      // Les messages n'apparaissent qu'une fois le champ quitté.
      expect(p.el.querySelector('#u-email-error')).toBeNull();
      for (const sel of ['#u-email', '#u-name']) p.el.querySelector(sel)!.dispatchEvent(new Event('blur'));
      await p.flush();
      expect(p.el.querySelector('#u-email-error')?.textContent).toBe('Indiquez une adresse e-mail valide (par exemple : prenom.nom@banque.gn).');
      expect(p.el.querySelector('#u-name-error')?.textContent).toBe('Indiquez le prénom et le nom, de 2 lettres au moins chacun (par exemple : Mariama Diallo).');
      await p.type('#u-email', 'x@banque.demo');
      expect(p.button('Créer le compte')!.disabled).toBe(true);
      await p.type('#u-name', 'Xavier Camara');
      expect(p.el.querySelector('#u-name-error')).toBeNull();
      expect(p.button('Créer le compte')!.disabled).toBe(false);
      await p.check('input[name=role][value=AGENT]', false);
      expect(p.button('Créer le compte')!.disabled).toBe(true);
    });

    it('désactive un compte ; envoie un nouveau mot de passe après confirmation', async () => {
      const p = await setup();
      await p.click('Désactiver', p.row('Mamadou Camara'));
      const patch = http.expectOne('/api/users/u2');
      expect(patch.request.body).toEqual({ active: false });
      patch.flush(user('u2', 'Mamadou Camara', { active: false }));
      await p.flush();
      expect(p.row('Mamadou Camara')!.textContent).toContain('Désactivé');
      expect(p.toasts('success')).toEqual(['Compte de Mamadou Camara désactivé — Ses sessions sont fermées et ce compte ne permet plus de se connecter.']);

      await p.click('Nouveau mot de passe', p.row('Aïssatou Bah'));
      expect(p.el.querySelector('input[name=newPassword]')).toBeNull();
      expect(p.row('Aïssatou Bah')!.textContent).toMatch(/l’actuel ne fonctionnera plus/i);
      await p.click('Annuler', p.row('Aïssatou Bah'));
      http.expectNone('/api/users/u3/reset-password');

      await p.click('Nouveau mot de passe', p.row('Aïssatou Bah'));
      await p.click('Envoyer', p.row('Aïssatou Bah'));
      const reset = http.expectOne('/api/users/u3/reset-password');
      expect(reset.request.body).toEqual({});
      reset.flush({ ok: true, accessSentTo: 'aissatou@banque.demo' });
      await p.flush();
      expect(p.toasts('success')).toContain('Nouveau mot de passe envoyé — À aissatou@banque.demo. L’ancien ne fonctionne plus.');
    });

    it('photo d’un agent : réduite dans le navigateur puis envoyée', async () => {
      const resize = vi.fn().mockResolvedValue('data:image/jpeg;base64,AAAA');
      const p = await renderPage(AdminUsers, { inputs: { agency: AGENCY }, providers: [{ provide: PHOTO_RESIZER, useValue: resize }] });
      http = p.http;
      http.expectOne('/api/users').flush(USERS);
      await p.flush();
      const input = p.el.querySelector<HTMLInputElement>('input[type=file][name=photo-u2]')!;
      const file = new File(['x'], 'photo.jpg', { type: 'image/jpeg' });
      Object.defineProperty(input, 'files', { value: [file] });
      input.dispatchEvent(new Event('change'));
      await p.flush();
      expect(resize).toHaveBeenCalledWith(file);
      const req = http.expectOne('/api/users/u2/photo');
      expect(req.request.method).toBe('PUT');
      expect(req.request.body).toEqual({ image: 'data:image/jpeg;base64,AAAA' });
      req.flush(null, { status: 204, statusText: 'No Content' });
      await p.flush();
      expect(p.toasts('success')[0]).toMatch(/^Photo de Mamadou Camara enregistrée — /);
    });

    it("on ne désactive pas son propre compte", async () => {
      const p = await setup();
      expect(p.button('Désactiver', p.row('Kadiatou Barry'))).toBeUndefined();
    });

    it('corrige une adresse mal saisie : le nouvel accès part à la bonne adresse', async () => {
      const p = await setup();
      await p.click('Corriger l’e-mail', p.row('Mamadou Camara'));
      const field = p.el.querySelector<HTMLInputElement>('#email-u2')!;
      expect(field.value).toBe('u2@banque.demo');
      expect(p.row('Mamadou Camara')!.textContent).toMatch(/nouveau mot de passe.*nouvelle adresse/i);
      expect(p.button('Envoyer l’accès', p.row('Mamadou Camara'))!.disabled).toBe(true);
      await p.type('#email-u2', 'pas-une-adresse');
      expect(p.button('Envoyer l’accès', p.row('Mamadou Camara'))!.disabled).toBe(true);
      await p.type('#email-u2', ' Mamadou.Camara@banque.demo ');
      await p.click('Envoyer l’accès', p.row('Mamadou Camara'));
      const req = http.expectOne('/api/users/u2/email');
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({ email: 'mamadou.camara@banque.demo' });
      req.flush({ ...user('u2', 'Mamadou Camara', { email: 'mamadou.camara@banque.demo' }), accessSentTo: 'mamadou.camara@banque.demo' });
      await p.flush();
      expect(p.row('Mamadou Camara')!.textContent).toContain('mamadou.camara@banque.demo');
      expect(p.el.querySelector('#email-u2')).toBeNull();
      expect(p.toasts('success')).toEqual([
        'Adresse de Mamadou Camara corrigée — Son lien de connexion et un nouveau mot de passe ont été envoyés à mamadou.camara@banque.demo. L’ancienne adresse ne permet plus de se connecter.',
      ]);
    });

    it('adresse refusée par le serveur : notification d’erreur, saisie gardée ; pas pour son propre compte', async () => {
      const p = await setup();
      expect(p.button('Corriger l’e-mail', p.row('Kadiatou Barry'))).toBeUndefined();
      await p.click('Corriger l’e-mail', p.row('Mamadou Camara'));
      await p.type('#email-u2', 'u3@banque.demo');
      await p.click('Envoyer l’accès', p.row('Mamadou Camara'));
      http.expectOne('/api/users/u2/email').flush({ message: 'Un compte existe déjà avec cet e-mail' }, { status: 409, statusText: 'Conflict' });
      await p.flush();
      expect(p.toasts('error')).toEqual(['Adresse non corrigée — Un compte existe déjà avec cet e-mail']);
      expect(p.el.querySelector<HTMLInputElement>('#email-u2')!.value).toBe('u3@banque.demo');
    });
  });

  describe('Services', () => {
    const setup = async () => {
      const p = await renderPage(AdminServices, { inputs: { agency: AGENCY } });
      http = p.http;
      http.expectOne('/api/agencies/a1/services').flush(SERVICES);
      await p.flush();
      return p;
    };

    it('retirer un service de la borne', async () => {
      const p = await setup();
      await p.check('input[name=active]', false, p.row('Crédit'));
      const req = http.expectOne('/api/services/s-k');
      expect(req.request.body).toEqual({ active: false });
      req.flush({ ...SERVICES[1], active: false });
      await p.flush();
      expect(p.toasts('success')).toEqual(['« Crédit » retiré de la borne — La borne ne délivre plus de ticket pour ce service.']);
    });

    it('modifier la durée moyenne et le quota', async () => {
      const p = await setup();
      await p.type('input[name=avg]', '25', p.row('Crédit'));
      const avg = http.expectOne('/api/services/s-k');
      expect(avg.request.body).toEqual({ avgServiceMinutes: 25 });
      avg.flush({ ...SERVICES[1], avgServiceMinutes: 25 });
      await p.flush();
      await p.type('input[name=quota]', '', p.row('Caisse'));
      expect(http.match('/api/services/s-c')).toHaveLength(0);
      await p.type('input[name=quota]', '120', p.row('Caisse'));
      http.expectOne('/api/services/s-c').flush({ ...SERVICES[0], dailyQuota: 120 });
      await p.flush();
      expect(p.toasts('success')).toEqual([
        'Durée moyenne de « Crédit » : 25 min — Elle sert à estimer l’attente annoncée sur le ticket.',
        'Quota de « Caisse » : 120 tickets par jour — Au-delà, la borne ne délivre plus de ticket pour ce service jusqu’au lendemain.',
      ]);
    });

    it('nom en anglais : affiché à la borne aux visiteurs qui choisissent l’anglais ; vidé, la borne reprend le français', async () => {
      const p = await setup();
      await p.type('input[name=nameEn]', ' Loans ', p.row('Crédit'));
      const req = http.expectOne('/api/services/s-k');
      expect(req.request.body).toEqual({ name: { ...SERVICES[1].name, en: 'Loans' } });
      req.flush({ ...SERVICES[1], name: { ...SERVICES[1].name, en: 'Loans' } });
      await p.flush();
      expect(p.toasts('success')).toEqual(['Nom anglais de « Crédit » : Loans — La borne l’affiche aux visiteurs qui choisissent l’anglais.']);
      await p.type('input[name=nameEn]', '', p.row('Crédit'));
      const cleared = http.expectOne('/api/services/s-k');
      expect(cleared.request.body).toEqual({ name: SERVICES[1].name });
      cleared.flush(SERVICES[1]);
      await p.flush();
    });

    it('valeur refusée : rien n’est envoyé, le champ reprend sa valeur, une notification dit quoi saisir', async () => {
      const p = await setup();
      const avg = p.row('Crédit')!.querySelector<HTMLInputElement>('input[name=avg]')!;
      const before = avg.value;
      await p.type('input[name=avg]', '0', p.row('Crédit'));
      expect(http.match('/api/services/s-k')).toHaveLength(0);
      expect(avg.value).toBe(before);
      expect(p.toasts('warning')).toEqual(['Durée non enregistrée — Indiquez un nombre entier de minutes, de 1 à 240.']);
    });

    it('refus du serveur : notification d’erreur et liste rechargée', async () => {
      const p = await setup();
      await p.check('input[name=active]', false, p.row('Crédit'));
      http.expectOne('/api/services/s-k').flush({ message: 'Ce service est le seul du guichet 2' }, { status: 409, statusText: 'Conflict' });
      await p.flush();
      expect(p.toasts('error')).toEqual(['Service K non enregistré — Ce service est le seul du guichet 2']);
      http.expectOne('/api/agencies/a1/services').flush(SERVICES);
      await p.flush();
    });
  });

  describe('Services ajoutés par le client', () => {
    const setup = async () => {
      const p = await renderPage(AdminServices, { inputs: { agency: AGENCY } });
      http = p.http;
      http.expectOne('/api/agencies/a1/services').flush(SERVICES);
      await p.flush();
      await p.click('Ajouter un service');
      http.expectOne('/api/agencies/a1/counters').flush(COUNTERS);
      await p.flush();
      return p;
    };

    it('ajoute un service : lettre proposée d’après le nom, guichets choisis, il rejoint la liste', async () => {
      const p = await setup();
      const form = p.el.querySelector('[data-testid=service-form]')!;
      expect(form).toBeTruthy();
      expect(p.el.querySelector<HTMLInputElement>('#svc-name')!.placeholder).toBe('Ex. : Transfert d’argent');
      await p.type('#svc-name', 'Western Union');
      expect(p.el.querySelector<HTMLInputElement>('#svc-prefix')!.value).toBe('W');
      await p.check('input[name=svc-icon][value=cash]', true);
      await p.type('#svc-color', '#ffcc00');
      await p.type('#svc-minutes', '6');
      await p.check('input[name=svc-counter][value=c1]', true);
      await p.click('Ajouter le service');
      const req = http.expectOne((r) => r.method === 'POST' && r.url === '/api/agencies/a1/services');
      expect(req.request.body).toEqual({
        name: { fr: 'Western Union' },
        prefix: 'W',
        icon: 'cash',
        color: '#ffcc00',
        avgServiceMinutes: 6,
        dailyQuota: null,
        counterIds: ['c1'],
      });
      req.flush(svc('s-w', 'W', 'Western Union', { color: '#ffcc00', avgServiceMinutes: 6, sortOrder: 2 }));
      await p.flush();
      expect(p.row('Western Union')).toBeTruthy();
      // lettre lisible sur une couleur claire : texte foncé sur le jaune
      expect(p.row('Western Union')!.querySelector<HTMLElement>('.prefix')!.style.color).toBe('rgb(19, 35, 63)');
      expect(p.el.querySelector('[data-testid=service-form]')).toBeNull();
      expect(p.toasts('success')).toEqual([
        'Service « Western Union » ajouté — Ses tickets commencent par W ; il est proposé à la borne et traité au Guichet 1.',
      ]);
    });

    it('sans guichet : ajouté quand même, avec la consigne de l’affecter', async () => {
      const p = await setup();
      await p.type('#svc-name', 'Change');
      // C est pris par la Caisse : la lettre suivante du nom
      expect(p.el.querySelector<HTMLInputElement>('#svc-prefix')!.value).toBe('H');
      await p.click('Ajouter le service');
      const req = http.expectOne('/api/agencies/a1/services');
      expect(req.request.body.counterIds).toEqual([]);
      req.flush(svc('s-h', 'H', 'Change'));
      await p.flush();
      expect(p.toasts('warning')).toEqual([
        'Service « Change » ajouté — Aucun guichet ne le traite encore : choisissez-en un dans Guichets, sinon ses tickets attendront.',
      ]);
    });

    it('lettre déjà prise ou nom trop court : ajout impossible, la raison est affichée', async () => {
      const p = await setup();
      await p.type('#svc-name', 'C');
      expect(p.button('Ajouter le service')!.disabled).toBe(true);
      await p.type('#svc-name', 'Change');
      await p.type('#svc-prefix', 'k');
      expect(p.el.querySelector('[data-testid=service-problem]')!.textContent).toContain('La lettre K est déjà utilisée par « Crédit »');
      expect(p.button('Ajouter le service')!.disabled).toBe(true);
      await p.type('#svc-prefix', 'x');
      expect(p.button('Ajouter le service')!.disabled).toBe(false);
      await p.click('Annuler');
      expect(p.el.querySelector('[data-testid=service-form]')).toBeNull();
      http.expectNone('/api/agencies/a1/services');
    });

    it('refus du serveur : notification d’erreur, formulaire gardé', async () => {
      const p = await setup();
      await p.type('#svc-name', 'Change');
      await p.click('Ajouter le service');
      http
        .expectOne('/api/agencies/a1/services')
        .flush({ message: 'La lettre H est déjà utilisée par « Hors guichet » dans cette agence : choisissez-en une autre.' }, { status: 409, statusText: 'Conflict' });
      await p.flush();
      expect(p.toasts('error')).toEqual(['Service non ajouté — La lettre H est déjà utilisée par « Hors guichet » dans cette agence : choisissez-en une autre.']);
      expect(p.el.querySelector<HTMLInputElement>('#svc-name')!.value).toBe('Change');
    });

    it('retirer un service après confirmation ; s’il a déjà servi, le message propose de le désactiver', async () => {
      const p = await renderPage(AdminServices, { inputs: { agency: AGENCY } });
      http = p.http;
      http.expectOne('/api/agencies/a1/services').flush(SERVICES);
      await p.flush();
      await p.click('Retirer', p.row('Crédit'));
      expect(p.row('Crédit')!.textContent).toMatch(/Retirer « Crédit » \?/);
      await p.click('Annuler', p.row('Crédit'));
      http.expectNone('/api/services/s-k');

      await p.click('Retirer', p.row('Crédit'));
      await p.click('Confirmer', p.row('Crédit'));
      http.expectOne((r) => r.method === 'DELETE' && r.url === '/api/services/s-k').flush(null, { status: 204, statusText: 'No Content' });
      await p.flush();
      expect(p.row('Crédit')).toBeFalsy();
      expect(p.toasts('success')).toEqual(['Service « Crédit » retiré — Il n’apparaît plus à la borne ni aux guichets.']);

      await p.click('Retirer', p.row('Caisse'));
      await p.click('Confirmer', p.row('Caisse'));
      http
        .expectOne('/api/services/s-c')
        .flush({ message: '« Caisse » a déjà servi : son historique doit rester dans les rapports. Pour ne plus le proposer, désactivez-le.' }, { status: 409, statusText: 'Conflict' });
      await p.flush();
      expect(p.toasts('error')).toEqual([
        'Service « Caisse » non retiré — « Caisse » a déjà servi : son historique doit rester dans les rapports. Pour ne plus le proposer, désactivez-le.',
      ]);
      expect(p.row('Caisse')).toBeTruthy();
    });
  });

  describe('Guichets', () => {
    it('choisir les services traités par un guichet', async () => {
      const p = await renderPage(AdminCounters, { inputs: { agency: AGENCY } });
      http = p.http;
      http.expectOne('/api/agencies/a1/counters').flush(COUNTERS);
      http.expectOne('/api/agencies/a1/services').flush(SERVICES);
      await p.flush();
      await p.check('input[value=s-k]', true, p.row('Guichet 1'));
      const req = http.expectOne('/api/counters/c1/services');
      expect(req.request.method).toBe('PUT');
      expect(req.request.body).toEqual({ serviceIds: ['s-c', 's-k'] });
      req.flush({ ...COUNTERS[0], serviceIds: ['s-c', 's-k'] });
      await p.flush();
      expect(p.toasts('success')).toEqual(['Guichet 1 traite désormais « K Crédit » — Les clients de ce service peuvent y être appelés.']);
    });

    it('écran de guichet : afficher le nom (et la photo) de l’agent présent', async () => {
      const p = await renderPage(AdminCounters, { inputs: { agency: AGENCY } });
      http = p.http;
      http.expectOne('/api/agencies/a1/counters').flush(COUNTERS);
      http.expectOne('/api/agencies/a1/services').flush(SERVICES);
      await p.flush();
      expect(p.el.querySelector<HTMLInputElement>('input[name=counterAgentDisplay][value=NONE]')!.checked).toBe(true);
      await p.check('input[name=counterAgentDisplay][value=NAME_PHOTO]', true);
      const req = http.expectOne('/api/agencies/a1');
      expect(req.request.method).toBe('PATCH');
      expect(req.request.body).toEqual({ counterAgentDisplay: 'NAME_PHOTO' });
      req.flush({ ...AGENCY, counterAgentDisplay: 'NAME_PHOTO' });
      await p.flush();
      expect(p.toasts('success')).toEqual([
        'Écran de guichet mis à jour — Les écrans de guichet montrent le prénom et la photo de l’agent présent.',
      ]);
    });

    it('un guichet garde au moins un service', async () => {
      const p = await renderPage(AdminCounters, { inputs: { agency: AGENCY } });
      http = p.http;
      http.expectOne('/api/agencies/a1/counters').flush(COUNTERS);
      http.expectOne('/api/agencies/a1/services').flush(SERVICES);
      await p.flush();
      const only = p.row('Guichet 1')!.querySelector<HTMLInputElement>('input[value=s-c]')!;
      expect(only.disabled).toBe(true);
    });
  });

  describe('Motifs de rejet', () => {
    it('ajouter un motif', async () => {
      const p = await renderPage(AdminReasons, { inputs: { agency: AGENCY } });
      http = p.http;
      http.expectOne('/api/agencies/a1/reject-reasons').flush([{ id: 'r1', label: 'Dossier incomplet' }]);
      await p.flush();
      expect(p.el.textContent).toContain('Dossier incomplet');
      await p.type('input[name=label]', 'Système bancaire indisponible');
      await p.click('Ajouter le motif');
      const req = http.expectOne('/api/organizations/o1/reject-reasons');
      expect(req.request.body).toEqual({ label: 'Système bancaire indisponible' });
      req.flush({ id: 'r2', label: 'Système bancaire indisponible' });
      await p.flush();
      expect(p.el.textContent).toContain('Système bancaire indisponible');
      expect(p.el.querySelector<HTMLInputElement>('input[name=label]')!.value).toBe('');
      expect(p.toasts('success')).toEqual([
        'Motif « Système bancaire indisponible » ajouté — Les agents de toutes les agences de Banque de démonstration peuvent le choisir.',
      ]);
    });
  });

  describe('Équipements', () => {
    const DEVICES = [
      { id: 'd1', agencyId: 'a1', type: 'KIOSK', name: 'Borne entrée', lastSeenAt: null, state: null, online: false, problems: [] },
    ];
    const setup = async (agency = AGENCY) => {
      const p = await renderPage(AdminDevices, { inputs: { agency } });
      http = p.http;
      http.expectOne('/api/agencies/a1/devices').flush(DEVICES);
      http.expectOne('/api/agencies/a1/counters').flush(COUNTERS);
      await p.flush();
      return p;
    };

    it("enregistrer un écran de guichet : jeton affiché une fois, avec l'adresse d'appairage", async () => {
      const p = await setup();
      await p.type('select[name=type]', 'COUNTER_DISPLAY');
      await p.type('select[name=counter]', 'c2');
      await p.type('input[name=name]', 'Écran guichet 2');
      await p.click('Enregistrer l’équipement');
      const req = http.expectOne((r) => r.method === 'POST' && r.url === '/api/agencies/a1/devices');
      expect(req.request.body).toEqual({ type: 'COUNTER_DISPLAY', name: 'Écran guichet 2' });
      req.flush({
        device: { id: 'd2', agencyId: 'a1', type: 'COUNTER_DISPLAY', name: 'Écran guichet 2', lastSeenAt: null, state: null, online: false, problems: [] },
        token: 'JETON-SECRET',
      });
      await p.flush();
      expect(p.toasts('success')).toEqual(['« Écran guichet 2 » enregistré — Notez son jeton maintenant : il ne sera plus affiché.']);
      const once = p.el.querySelector('[data-testid="token"]')!.textContent!;
      expect(once).toContain('JETON-SECRET');
      expect(once).toContain('/ecran/a1/guichet/c2?jeton=JETON-SECRET');
      await p.click('J’ai noté le jeton');
      expect(p.el.textContent).not.toContain('JETON-SECRET');
      expect(p.el.textContent).toContain('Écran guichet 2');
    });

    it('retirer un équipement après confirmation', async () => {
      const p = await setup();
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
      await p.click('Retirer', p.row('Borne entrée'));
      expect(confirm).toHaveBeenCalled();
      http.expectOne('/api/devices/d1').flush({});
      await p.flush();
      expect(p.el.textContent).not.toContain('Borne entrée');
      expect(p.toasts('success')).toEqual(['« Borne entrée » retiré — Son jeton ne fonctionne plus.']);
      confirm.mockRestore();
    });

    it('copier une adresse : notification, ou consigne si le presse-papiers est refusé', async () => {
      const p = await setup();
      const writeText = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
      await p.click('Copier', p.row('Borne'));
      expect(writeText).toHaveBeenCalledWith(`${location.origin}/borne/a1`);
      expect(p.toasts('info')).toEqual(['Adresse « Borne » copiée — Collez-la avec Ctrl+V là où elle doit servir.']);
      writeText.mockRejectedValue(new Error('refusé'));
      await p.click('Copier', p.row('Borne'));
      expect(p.toasts('warning')[0]).toMatch(/^Copie impossible — /);
    });

    it("adresses de la borne, du grand écran et de chaque écran de guichet, avec l'identifiant de l'agence", async () => {
      const p = await setup();
      const box = p.el.querySelector('[data-testid="addresses"]')!.textContent!;
      expect(box).toContain('a1');
      // Identifiants à donner au super-administrateur pour relier l'agence au serveur central.
      expect(box).toMatch(/Identifiant du client\s*:\s*o1/);
      expect(box).toContain(`${location.origin}/borne/a1`);
      expect(box).toContain(`${location.origin}/ecran/a1`);
      expect(box).toContain('Guichet 2');
      expect(box).toContain(`${location.origin}/ecran/a1/guichet/c2`);
    });

    it('verrouiller la borne et les écrans', async () => {
      const p = await setup();
      await p.check('input[name=kioskLocked]', true);
      const req = http.expectOne('/api/agencies/a1');
      expect(req.request.body).toEqual({ kioskLocked: true });
      req.flush({ ...AGENCY, kioskLocked: true });
      await p.flush();
      expect(p.toasts('success')).toEqual(['Borne et écrans verrouillés — Seuls les équipements enregistrés, avec leur jeton, fonctionnent désormais.']);
    });

    it('plateforme sur Internet : verrouillage imposé, case cochée et grisée, avec l’explication', async () => {
      const p = await setup({ ...AGENCY, kioskLocked: true, kioskLockForced: true });
      const box = p.el.querySelector<HTMLInputElement>('input[name=kioskLocked]')!;
      expect(box.checked).toBe(true);
      expect(box.disabled).toBe(true);
      expect(p.el.querySelector('.lock')!.textContent).toContain('imposé par la plateforme');
      box.click();
      await p.flush();
      http.expectNone('/api/agencies/a1');
    });
  });

  describe('Agences (créées par l’administrateur du client)', () => {
    const KIPE = { ...AGENCY, id: 'a2', code: 'KIP', name: 'Agence de Kipé' };

    it('client encore sans agence : la page propose de créer la première, sans message d’erreur', async () => {
      const p = await renderPage(AdminPage);
      http = p.http;
      http.expectOne('/api/agencies').flush([]);
      await p.flush();
      expect(p.el.querySelector('[role=alert]')).toBeNull();
      expect(p.el.textContent).toContain('Créez votre première agence');
      expect(p.el.querySelector('#ag-code')).not.toBeNull();
    });

    it('crée une agence : code, nom, guichets ; elle devient l’agence affichée', async () => {
      const p = await renderPage(AdminPage, { inputs: { section: 'agencies' } });
      http = p.http;
      http.expectOne('/api/agencies').flush([AGENCY]);
      await p.flush();
      const list = p.el.querySelector('[data-testid="agencies"]')!.textContent!;
      expect(list).toContain('Agence de Kaloum');
      expect(list).toContain('KAL');

      const submit = () => p.button('Créer l’agence')!;
      expect(submit().disabled).toBe(true);
      await p.type('#ag-code', ' KIP ');
      await p.type('#ag-name', 'Agence de Kipé');
      await p.type('#ag-counters', '51');
      expect(submit().disabled).toBe(true);
      await p.type('#ag-counters', '3');
      expect(submit().disabled).toBe(false);
      await p.click('Créer l’agence');
      const req = http.expectOne((r) => r.method === 'POST' && r.url === '/api/organizations/o1/agencies');
      expect(req.request.body).toEqual({ agencyCode: 'KIP', agencyName: 'Agence de Kipé', counterCount: 3 });
      req.flush({ agency: { id: 'a2', organizationId: 'o1', code: 'KIP', name: 'Agence de Kipé' } });
      await p.flush();
      http.expectOne('/api/agencies').flush([AGENCY, KIPE]);
      await p.flush();
      expect(p.toasts('success')).toEqual([
        'Agence « Agence de Kipé » créée — 3 guichets et les services de votre secteur. Créez maintenant son personnel (Utilisateurs) et enregistrez ses équipements.',
      ]);
      expect(p.el.querySelector<HTMLSelectElement>('select#agency')!.value).toBe('a2');
      expect(p.el.querySelector<HTMLInputElement>('#ag-code')!.value).toBe('');
    });

    it('code déjà pris : le message du serveur', async () => {
      const p = await renderPage(AdminPage, { inputs: { section: 'agencies' } });
      http = p.http;
      http.expectOne('/api/agencies').flush([AGENCY]);
      await p.flush();
      await p.type('#ag-code', 'KAL');
      await p.type('#ag-name', 'Doublon');
      await p.click('Créer l’agence');
      http
        .expectOne('/api/organizations/o1/agencies')
        .flush({ message: 'Code d’agence déjà utilisé chez ce client' }, { status: 409, statusText: 'Conflict' });
      await p.flush();
      expect(p.toasts('error')).toEqual(['Agence non créée — Code d’agence déjà utilisé chez ce client']);
      expect(p.el.querySelector<HTMLInputElement>('#ag-name')!.value).toBe('Doublon');
    });

    it('un administrateur d’agence ne crée pas d’agence : retour aux utilisateurs', async () => {
      const p = await renderPage(AdminPage, { agencyId: 'a1', inputs: { section: 'agencies' } });
      http = p.http;
      http.expectOne('/api/agencies').flush([AGENCY]);
      await p.flush();
      http.expectOne('/api/users').flush([]);
      await p.flush();
      expect(p.el.querySelector('#ag-code')).toBeNull();
    });
  });

  describe('Page', () => {
    it('sans rubrique dans l’adresse : les utilisateurs', async () => {
      const p = await renderPage(AdminPage);
      http = p.http;
      http.expectOne('/api/agencies').flush([AGENCY]);
      await p.flush();
      http.expectOne('/api/users').flush([]);
      await p.flush();
      expect(p.el.textContent).toContain('Ajouter un utilisateur');
    });

    it('la rubrique vient du menu de gauche (?section=services)', async () => {
      const p = await renderPage(AdminPage, { inputs: { section: 'services' } });
      http = p.http;
      http.expectOne('/api/agencies').flush([AGENCY]);
      await p.flush();
      http.expectOne('/api/agencies/a1/services').flush(SERVICES);
      await p.flush();
      expect(p.el.textContent).toContain('Crédit');
      http.expectNone('/api/users');
    });

    it('rubrique inconnue : retour aux utilisateurs', async () => {
      const p = await renderPage(AdminPage, { inputs: { section: 'n-importe-quoi' } });
      http = p.http;
      http.expectOne('/api/agencies').flush([AGENCY]);
      await p.flush();
      http.expectOne('/api/users').flush([]);
      await p.flush();
    });
  });
  describe('Interface en anglais', () => {
    const english = async () => {
      TestBed.inject(I18n).use('en');
    };

    it('utilisateurs : rôles, boutons et notification en anglais', async () => {
      const p = await renderPage(AdminUsers, { inputs: { agency: AGENCY } });
      http = p.http;
      await english();
      http.expectOne('/api/users').flush([user('u3', 'Aïssatou Bah', { roles: ['SUPERVISOR'] }), user('u-admin', 'Kadiatou Barry', { roles: ['ADMIN'], agencyId: null })]);
      await p.flush();
      const text = p.el.textContent!;
      expect(text).toContain('Users');
      expect(text).toContain('Branch manager');
      expect(text).toContain('All agencies');
      expect(text).toContain('New password');
      await p.click('Add a user');
      await p.type('#u-name', 'x');
      p.el.querySelector<HTMLInputElement>('#u-name')!.dispatchEvent(new Event('blur'));
      await p.flush();
      expect(p.el.querySelector('#u-name-error')!.textContent).not.toMatch(/caract/);
    });

    it('guichets : libellés et nom anglais du service', async () => {
      const p = await renderPage(AdminCounters, { inputs: { agency: AGENCY } });
      http = p.http;
      await english();
      http.expectOne('/api/agencies/a1/counters').flush(COUNTERS);
      http.expectOne('/api/agencies/a1/services').flush([svc('s-c', 'C', 'Caisse', { name: { fr: 'Caisse', en: 'Cash desk' } }), SERVICES[1]]);
      await p.flush();
      const text = p.el.textContent!;
      expect(text).toContain('Counter screen: show the agent on duty');
      expect(text).toContain('Services handled');
      expect(text).toContain('Closed');
      expect(text).toContain('C Cash desk');
      expect(text).toContain('K Crédit');
    });

    it('équipements : type, état et boutons en anglais', async () => {
      const d = await renderPage(AdminDevices, { inputs: { agency: AGENCY } });
      http = d.http;
      await english();
      http.expectOne('/api/agencies/a1/devices').flush([
        { id: 'd1', agencyId: 'a1', type: 'KIOSK', name: 'Borne entrée', lastSeenAt: null, state: null, online: false, problems: [] },
      ]);
      http.expectOne('/api/agencies/a1/counters').flush(COUNTERS);
      await d.flush();
      const dt = d.el.textContent!;
      expect(dt).toContain('Touch kiosk');
      expect(dt).toContain('Offline');
      expect(dt).toContain('Never');
      expect(dt).toContain('Register the device');
    });

    it('services : en-têtes et problème du formulaire en anglais', async () => {
      const p = await renderPage(AdminServices, { inputs: { agency: AGENCY } });
      http = p.http;
      await english();
      http.expectOne('/api/agencies/a1/services').flush(SERVICES);
      await p.flush();
      expect(p.el.textContent).toContain('English name');
      await p.click('Add a service');
      http.expectOne('/api/agencies/a1/counters').flush(COUNTERS);
      await p.flush();
      expect(p.el.querySelector('[data-testid=service-problem]')!.textContent).toContain('Enter the service name');
      expect(p.el.textContent).toContain('Cash desk');
    });
  });
});
