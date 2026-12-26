import { renderPage } from '../../../testing/render-page';
import { AdminPage } from './admin.page';
import { AdminUsers } from './admin-users';
import { AdminServices } from './admin-services';
import { AdminCounters } from './admin-counters';
import { AdminReasons } from './admin-reasons';
import { AdminDevices } from './admin-devices';
import { AGENCY, COUNTERS, SERVICES, user } from './admin-fixtures';
import type { HttpTestingController } from '@angular/common/http/testing';
import { PHOTO_RESIZER } from '../../ui/photo';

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
      expect(text).toContain("Chef d'agence");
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
      expect(p.el.querySelector('[role=status]')!.textContent).toMatch(/envoyés à mariama@banque\.demo/);
    });

    it('e-mail invalide ou aucun rôle : création impossible', async () => {
      const p = await setup();
      await p.click('Ajouter un utilisateur');
      await p.type('#u-email', 'pas-un-email');
      await p.type('#u-name', 'Xavier');
      await p.check('input[name=role][value=AGENT]', true);
      expect(p.button('Créer le compte')!.disabled).toBe(true);
      await p.type('#u-email', 'x@banque.demo');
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
      expect(p.el.textContent).toContain('Nouveau mot de passe envoyé à aissatou@banque.demo');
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
      expect(p.el.querySelector('[role=status]')!.textContent).toContain('Photo de Mamadou Camara enregistrée');
    });

    it("on ne désactive pas son propre compte", async () => {
      const p = await setup();
      expect(p.button('Désactiver', p.row('Kadiatou Barry'))).toBeUndefined();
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
      expect(http.expectOne('/api/services/s-c').request.body).toEqual({ dailyQuota: 120 });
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
      confirm.mockRestore();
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
      expect(p.el.querySelector('[role=status]')!.textContent).toContain('Agence « Agence de Kipé » créée');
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
      expect(p.el.querySelector('[role=alert]')!.textContent).toContain('déjà utilisé');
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
});
