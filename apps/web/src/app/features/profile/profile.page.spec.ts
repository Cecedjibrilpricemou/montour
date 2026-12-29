import type { Profile, SessionInfo } from '../../core/models';
import { AuthStore } from '../../core/auth.store';
import { TestBed } from '@angular/core/testing';
import { renderPage } from '../../../testing/render-page';
import { PHOTO_RESIZER } from '../../ui/photo';
import { describeDevice, ipLabel, ProfilePage, since, strength } from './profile.page';

const ME: Profile = {
  id: 'u-admin',
  email: 'admin@b.c',
  fullName: 'Kadiatou Barry',
  roles: ['ADMIN', 'SUPERVISOR'],
  organizationId: 'o1',
  organizationName: 'Banque de démonstration',
  agencyId: 'a1',
  agencyName: 'Agence de Kaloum',
  hasPhoto: false,
  photoUpdatedAt: null,
  createdAt: '2026-01-10T09:00:00Z',
  brand: null,
  uiLanguage: 'fr',
};
const CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-A146) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0 Mobile Safari/537.36';
const SESSIONS: SessionInfo[] = [
  { id: 's-ici', createdAt: '2026-12-26T08:00:00Z', lastSeenAt: '2026-12-26T09:00:00Z', expiresAt: '2026-12-26T20:00:00Z', ip: '10.0.0.5', userAgent: CHROME_WIN, current: true },
  { id: 's-tel', createdAt: '2026-12-25T08:00:00Z', lastSeenAt: '2026-12-25T18:00:00Z', expiresAt: '2026-12-26T20:00:00Z', ip: '10.0.0.9', userAgent: ANDROID, current: false },
  { id: 's-pc2', createdAt: '2026-12-24T08:00:00Z', lastSeenAt: '2026-12-24T18:00:00Z', expiresAt: '2026-12-26T20:00:00Z', ip: null, userAgent: null, current: false },
];

async function setup(me: Partial<Profile> = {}, sessions = SESSIONS, resize = vi.fn()) {
  const p = await renderPage(ProfilePage, { providers: [{ provide: PHOTO_RESIZER, useValue: resize }] });
  p.http.expectOne('/api/me').flush({ ...ME, ...me });
  await p.flush();
  p.http.expectOne('/api/me/sessions').flush(sessions);
  await p.flush();
  return { ...p, resize };
}

describe('Mon profil', () => {
  describe('outils', () => {
    it('décrit l’appareil à partir du navigateur', () => {
      expect(describeDevice(CHROME_WIN)).toEqual({ label: 'Chrome sur Windows', mobile: false });
      expect(describeDevice(ANDROID)).toEqual({ label: 'Chrome sur Android', mobile: true });
      expect(describeDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile Safari/604.1').label).toBe('Safari sur iPhone ou iPad');
      expect(describeDevice('Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36 Edg/140.0').label).toBe('Edge sur Windows');
      expect(describeDevice('Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0').label).toBe('Firefox sur Linux');
      expect(describeDevice('Mozilla/5.0 (Windows NT 10.0) Chrome/138 Electron/37.0 Safari/537.36').label).toBe('Borne MonTour sur Windows');
      expect(describeDevice(null).label).toBe('Appareil inconnu');
    });

    it('dit depuis quand, en clair', () => {
      const now = Date.parse('2026-12-26T12:00:00Z');
      expect(since('2026-12-26T11:59:45Z', now)).toBe('à l’instant');
      expect(since('2026-12-26T11:55:00Z', now)).toBe('il y a 5 min');
      expect(since('2026-12-26T09:00:00Z', now)).toBe('il y a 3 h');
      expect(since('2026-12-20T09:00:00Z', now)).toContain('20 décembre');
    });

    it('rend l’adresse réseau lisible', () => {
      expect(ipLabel('::ffff:10.0.0.9')).toBe('10.0.0.9');
      expect(ipLabel('::1')).toBe('Ce poste');
      expect(ipLabel('::ffff:127.0.0.1')).toBe('Ce poste');
      expect(ipLabel(null)).toBe('Adresse inconnue');
    });

    it('évalue la solidité du mot de passe', () => {
      expect(strength('court')).toBe(0);
      expect(strength('abcdefgh')).toBe(1);
      expect(strength('abcdefghijkl')).toBe(2);
      expect(strength('Abcdefghijkl')).toBe(3);
      expect(strength('Abcdefghijk1!')).toBe(4);
    });
  });

  it('langue de l’interface : English traduit la page aussitôt et l’enregistre sur le compte', async () => {
    const p = await setup();
    const section = p.el.querySelector<HTMLElement>('[data-testid=language]')!;
    expect(section.textContent).toContain('Langue de l’interface');
    section.querySelector<HTMLButtonElement>('button[lang=en]')!.click();
    p.fixture.detectChanges();
    expect(p.el.querySelector('h1')!.textContent).toContain('My profile');
    expect(p.el.querySelector('#pw-title')!.textContent).toContain('Password');
    expect(p.el.querySelector('.roles')!.textContent).toContain('Administrator');
    expect(p.el.querySelector('[data-testid=sessions]')!.textContent).toContain('This device');
    expect(p.el.querySelector('[data-testid=sessions]')!.textContent).toContain('Chrome on Android');
    const put = p.http.expectOne('/api/me/language');
    expect(put.request.body).toEqual({ language: 'en' });
    put.flush({ ...ME, uiLanguage: 'en' });
    await p.flush();
  });

  it('carte d’identité : initiales, nom, e-mail, rôles, client et agence', async () => {
    const { el } = await setup();
    const card = el.querySelector('.identity')!;
    expect(card.querySelector('.avatar')!.textContent!.trim()).toBe('KB');
    expect(card.textContent).toContain('Kadiatou Barry');
    expect(card.textContent).toContain('admin@b.c');
    expect([...card.querySelectorAll('.badge')].map((b) => b.textContent)).toEqual(['Administrateur', 'Chef d’agence']);
    expect(card.textContent).toContain('Banque de démonstration');
    expect(card.textContent).toContain('Agence de Kaloum');
    expect(card.textContent).toContain('10 janvier 2026');
  });

  it('change le nom : bouton actif seulement si le nom change, puis le nom se met à jour partout', async () => {
    const p = await setup();
    const save = () => p.button('Enregistrer')!;
    expect(save().disabled).toBe(true);
    await p.type('#p-name', ' K');
    expect(save().disabled).toBe(true); // trop court
    expect(p.el.querySelector('#p-name-error')?.textContent).toBe('Indiquez le prénom et le nom, de 2 lettres au moins chacun (par exemple : Mariama Diallo).');
    await p.type('#p-name', 'Kadiatou');
    expect(save().disabled).toBe(true); // prénom seul
    await p.type('#p-name', 'Kadiatou B@rry');
    expect(p.el.querySelector('#p-name-error')?.textContent).toBe('Le nom ne peut contenir que des lettres, des espaces, des traits d’union et des apostrophes.');
    expect(save().disabled).toBe(true);
    await p.type('#p-name', '  Kadiatou Barry-Camara ');
    expect(p.el.querySelector('#p-name-error')).toBeNull();
    expect(save().disabled).toBe(false);
    await p.click('Enregistrer');
    const req = p.http.expectOne((r) => r.method === 'PATCH' && r.url === '/api/me');
    expect(req.request.body).toEqual({ fullName: 'Kadiatou Barry-Camara' });
    req.flush({ ...ME, fullName: 'Kadiatou Barry-Camara' });
    await p.flush();
    expect(p.toasts('success')).toEqual(['Nom enregistré — Vous apparaissez désormais sous le nom « Kadiatou Barry-Camara ».']);
    expect(p.el.querySelector('.identity h2')!.textContent).toBe('Kadiatou Barry-Camara');
    expect(TestBed.inject(AuthStore).user()!.fullName).toBe('Kadiatou Barry-Camara');
  });

  it('l’e-mail est en lecture seule (il se change auprès de l’administrateur)', async () => {
    const { el } = await setup();
    const email = el.querySelector<HTMLInputElement>('#p-email')!;
    expect(email.readOnly).toBe(true);
    expect(email.value).toBe('admin@b.c');
    expect(el.textContent).toContain('demandez à votre administrateur');
  });

  it('photo : réduite puis envoyée, le profil est rechargé', async () => {
    const resize = vi.fn().mockResolvedValue('data:image/jpeg;base64,AAAA');
    const p = await setup({}, SESSIONS, resize);
    const input = p.el.querySelector<HTMLInputElement>('.photo-btn input[type=file]')!;
    const file = new File(['x'], 'moi.png', { type: 'image/png' });
    Object.defineProperty(input, 'files', { value: [file] });
    input.dispatchEvent(new Event('change'));
    await p.flush();
    expect(resize).toHaveBeenCalledWith(file);
    const put = p.http.expectOne('/api/users/me/photo');
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual({ image: 'data:image/jpeg;base64,AAAA' });
    put.flush(null);
    await p.flush();
    p.http.expectOne('/api/me').flush({ ...ME, hasPhoto: true, photoUpdatedAt: '2026-12-26T10:00:00Z' });
    await p.flush();
    expect(p.el.querySelector('.identity .avatar img')!.getAttribute('src')).toContain('/api/me/photo?v=');
    expect(p.toasts('success')[0]).toMatch(/^Photo enregistrée — /);
  });

  it('photo : « Retirer la photo » n’apparaît qu’avec une photo', async () => {
    const p = await setup({ hasPhoto: true, photoUpdatedAt: '2026-12-26T10:00:00Z' });
    await p.click('Retirer la photo');
    const del = p.http.expectOne('/api/users/me/photo');
    expect(del.request.method).toBe('DELETE');
    del.flush(null);
    await p.flush();
    p.http.expectOne('/api/me').flush(ME);
    await p.flush();
    expect(p.button('Retirer la photo')).toBeUndefined();
    expect(p.toasts('success')).toEqual(['Photo retirée — Vos initiales la remplacent.']);
  });

  describe('mot de passe', () => {
    it('jauge de solidité et vérification de la confirmation', async () => {
      const p = await setup();
      const submit = () => p.button('Changer le mot de passe')!;
      expect(submit().disabled).toBe(true);
      await p.type('input[name=currentPassword]', 'ancien-mdp');
      await p.type('input[name=newPassword]', 'Nouveau-mdp-2026');
      expect(p.el.querySelector('.meter')!.getAttribute('data-score')).toBe('4');
      expect(p.el.querySelector('.meter')!.textContent).toContain('Excellent');
      await p.type('input[name=confirmPassword]', 'Nouveau-mdp-2025');
      expect(p.el.textContent).toContain('ne correspondent pas');
      expect(submit().disabled).toBe(true);
      await p.type('input[name=confirmPassword]', 'Nouveau-mdp-2026');
      expect(p.el.textContent).not.toContain('ne correspondent pas');
      expect(submit().disabled).toBe(false);
    });

    it('« Afficher » montre les saisies en clair', async () => {
      const p = await setup();
      const field = () => p.el.querySelector<HTMLInputElement>('input[name=newPassword]')!;
      expect(field().type).toBe('password');
      await p.click('Afficher');
      expect(field().type).toBe('text');
      await p.click('Masquer');
      expect(field().type).toBe('password');
    });

    it('changé : champs vidés, message, liste des appareils rechargée', async () => {
      const p = await setup();
      await p.type('input[name=currentPassword]', 'ancien-mdp');
      await p.type('input[name=newPassword]', 'Nouveau-mdp-2026');
      await p.type('input[name=confirmPassword]', 'Nouveau-mdp-2026');
      await p.click('Changer le mot de passe');
      const req = p.http.expectOne('/api/me/password');
      expect(req.request.body).toEqual({ currentPassword: 'ancien-mdp', newPassword: 'Nouveau-mdp-2026' });
      req.flush(null, { status: 204, statusText: 'No Content' });
      await p.flush();
      p.http.expectOne('/api/me/sessions').flush([SESSIONS[0]]);
      await p.flush();
      expect(p.toasts('success')).toEqual(['Mot de passe changé — Vos autres appareils ont été déconnectés ; cet appareil reste connecté.']);
      expect(p.el.querySelector<HTMLInputElement>('input[name=currentPassword]')!.value).toBe('');
      expect(p.el.querySelectorAll('.devices li')).toHaveLength(1);
    });

    it('mot de passe actuel faux : le message du serveur', async () => {
      const p = await setup();
      await p.type('input[name=currentPassword]', 'faux-mdp');
      await p.type('input[name=newPassword]', 'Nouveau-mdp-2026');
      await p.type('input[name=confirmPassword]', 'Nouveau-mdp-2026');
      await p.click('Changer le mot de passe');
      p.http
        .expectOne('/api/me/password')
        .flush({ message: 'Mot de passe actuel incorrect' }, { status: 400, statusText: 'Bad Request' });
      await p.flush();
      expect(p.toasts('error')).toEqual(['Mot de passe non changé — Mot de passe actuel incorrect']);
      // La saisie est gardée pour corriger le mot de passe actuel.
      expect(p.el.querySelector<HTMLInputElement>('input[name=newPassword]')!.value).toBe('Nouveau-mdp-2026');
      p.http.expectNone('/api/me/sessions');
    });
  });

  describe('appareils connectés', () => {
    it('liste : cet appareil en premier, les autres avec leur adresse et leur dernière activité', async () => {
      const { el } = await setup();
      const items = [...el.querySelectorAll('[data-testid=sessions] li')];
      expect(items).toHaveLength(3);
      expect(items[0]!.textContent).toContain('Chrome sur Windows');
      expect(items[0]!.textContent).toContain('Cet appareil');
      expect(items[0]!.querySelector('button')).toBeNull();
      expect(items[1]!.textContent).toContain('Chrome sur Android');
      expect(items[1]!.textContent).toContain('10.0.0.9');
      expect(items[2]!.textContent).toContain('Appareil inconnu');
      expect(items[2]!.textContent).toContain('Adresse inconnue');
    });

    it('déconnecte un appareil', async () => {
      const p = await setup();
      await p.click('Déconnecter', p.row('Chrome sur Android'));
      const req = p.http.expectOne('/api/me/sessions/s-tel');
      expect(req.request.method).toBe('DELETE');
      req.flush(null, { status: 204, statusText: 'No Content' });
      await p.flush();
      expect(p.row('Chrome sur Android')).toBeUndefined();
      expect(p.toasts('success')).toEqual(['Chrome sur Android déconnecté — Il devra se reconnecter avec votre mot de passe.']);
    });

    it('déconnecte tous les autres appareils', async () => {
      const p = await setup();
      await p.click('Déconnecter les autres appareils');
      const req = p.http.expectOne((r) => r.method === 'DELETE' && r.url === '/api/me/sessions');
      req.flush({ closed: 2 });
      await p.flush();
      expect(p.el.querySelectorAll('.devices li')).toHaveLength(1);
      expect(p.toasts('success')).toEqual(['2 appareils déconnectés — Seul cet appareil reste connecté à votre compte.']);
      expect(p.button('Déconnecter les autres appareils')).toBeUndefined();
    });

    it('seul cet appareil : pas de bouton pour déconnecter les autres', async () => {
      const p = await setup({}, [SESSIONS[0]!]);
      expect(p.button('Déconnecter les autres appareils')).toBeUndefined();
    });
  });
});
