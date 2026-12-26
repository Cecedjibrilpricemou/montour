import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthStore } from './auth.store';

const user = {
  id: 'u1',
  email: 'agent1@banque.demo',
  fullName: 'Agent 1',
  roles: ['AGENT'],
  organizationId: 'o1',
  agencyId: 'a1',
  active: true,
};

describe('AuthStore', () => {
  let store: AuthStore;
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    store = TestBed.inject(AuthStore);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('connexion : le serveur pose le cookie de session ; le navigateur ne garde aucun jeton', async () => {
    const done = store.login('agent1@banque.demo', 'Demo#2026!');
    const req = http.expectOne('/api/auth/login');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ email: 'agent1@banque.demo', password: 'Demo#2026!' });
    req.flush({ user });
    await done;

    expect(store.user()?.fullName).toBe('Agent 1');
    expect(store.isLoggedIn()).toBe(true);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('code par e-mail demandé (202) : pas encore connecté, le défi est renvoyé', async () => {
    const done = store.login('agent1@banque.demo', 'Demo#2026!');
    const challenge = { otpRequired: true, challenge: 'c'.repeat(43), email: 'a***1@banque.demo', expiresAt: '2026-12-26T10:10:00Z', resendInSeconds: 60, trustDays: 30 };
    http.expectOne('/api/auth/login').flush(challenge, { status: 202, statusText: 'Accepted' });
    expect(await done).toEqual(challenge);
    expect(store.isLoggedIn()).toBe(false);
  });

  it('code vérifié : connecté ; le choix du poste de confiance est transmis', async () => {
    const done = store.verifyOtp('c'.repeat(43), '482913', true);
    const req = http.expectOne('/api/auth/otp/verify');
    expect(req.request.body).toEqual({ challenge: 'c'.repeat(43), code: '482913', trustDevice: true });
    req.flush({ user });
    expect((await done).id).toBe('u1');
    expect(store.isLoggedIn()).toBe(true);
  });

  it('code refusé : message du serveur', async () => {
    const done = store.verifyOtp('c'.repeat(43), '000000', false);
    http.expectOne('/api/auth/otp/verify').flush({ message: 'Code incorrect. 4 essais restants.' }, { status: 401, statusText: 'Unauthorized' });
    await expect(done).rejects.toThrow('Code incorrect. 4 essais restants.');
    expect(store.isLoggedIn()).toBe(false);
  });

  it('renvoi du code', async () => {
    const done = store.resendOtp('c'.repeat(43));
    const req = http.expectOne('/api/auth/otp/resend');
    expect(req.request.body).toEqual({ challenge: 'c'.repeat(43) });
    req.flush({ expiresAt: 'x', resendInSeconds: 60 });
    expect((await done).resendInSeconds).toBe(60);
  });

  it('au chargement : la session est retrouvée auprès du serveur (cookie)', async () => {
    const done = store.restore();
    http.expectOne('/api/auth/me').flush(user);
    await done;
    expect(store.user()?.email).toBe('agent1@banque.demo');
    expect(store.isLoggedIn()).toBe(true);
  });

  it('au chargement : l’ancien jeton gardé par les versions précédentes est effacé', async () => {
    localStorage.setItem('qms.session', JSON.stringify({ token: 'ancien-jwt', user }));
    const done = store.restore();
    http.expectOne('/api/auth/me').flush(user);
    await done;
    expect(localStorage.getItem('qms.session')).toBeNull();
  });

  it('au chargement sans session valide : non connecté, sans erreur', async () => {
    const done = store.restore();
    http.expectOne('/api/auth/me').flush({ message: 'Connexion requise' }, { status: 401, statusText: 'Unauthorized' });
    await done;
    expect(store.isLoggedIn()).toBe(false);
  });

  it('au chargement, serveur injoignable : non connecté, sans erreur', async () => {
    const done = store.restore();
    http.expectOne('/api/auth/me').error(new ProgressEvent('error'));
    await done;
    expect(store.isLoggedIn()).toBe(false);
  });

  it('rôles : hasRole et page d’accueil selon le métier', async () => {
    const done = store.login('a', 'b');
    http.expectOne('/api/auth/login').flush({ user: { ...user, roles: ['SUPERVISOR'] } });
    await done;
    expect(store.hasRole('SUPERVISOR')).toBe(true);
    expect(store.hasRole('AGENT')).toBe(false);
    expect(store.homePath()).toBe('/supervision');
  });

  it('page d’accueil : agent → poste agent, administrateur → administration', () => {
    expect(AuthStore.homeFor(['AGENT'])).toBe('/agent');
    expect(AuthStore.homeFor(['ADMIN'])).toBe('/admin');
    expect(AuthStore.homeFor(['RECEPTION'])).toBe('/supervision');
    expect(AuthStore.homeFor(['SUPER_ADMIN'])).toBe('/clients');
  });

  it('déconnexion : la session est fermée sur le serveur', async () => {
    const done = store.login('a', 'b');
    http.expectOne('/api/auth/login').flush({ user });
    await done;
    const out = store.logout();
    const req = http.expectOne('/api/auth/logout');
    expect(req.request.method).toBe('POST');
    req.flush(null, { status: 204, statusText: 'No Content' });
    await out;
    expect(store.user()).toBeNull();
    expect(store.isLoggedIn()).toBe(false);
  });

  it('déconnexion hors réseau : on oublie l’utilisateur quand même', async () => {
    store.setUser(user as never);
    const out = store.logout();
    http.expectOne('/api/auth/logout').error(new ProgressEvent('error'));
    await out;
    expect(store.isLoggedIn()).toBe(false);
  });

  it('échec de connexion : message lisible, rien n’est gardé', async () => {
    const done = store.login('a', 'b');
    http.expectOne('/api/auth/login').flush({ message: 'E-mail ou mot de passe incorrect' }, { status: 401, statusText: 'Unauthorized' });
    await expect(done).rejects.toThrow('E-mail ou mot de passe incorrect');
    expect(store.isLoggedIn()).toBe(false);
  });
});
