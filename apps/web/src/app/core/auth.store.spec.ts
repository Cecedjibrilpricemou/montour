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

  it('connexion : garde le jeton et l’utilisateur, survit au rechargement', async () => {
    const done = store.login('agent1@banque.demo', 'Demo#2026!');
    const req = http.expectOne('/api/auth/login');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ email: 'agent1@banque.demo', password: 'Demo#2026!' });
    req.flush({ accessToken: 'jwt-123', user });
    await done;

    expect(store.token()).toBe('jwt-123');
    expect(store.user()?.fullName).toBe('Agent 1');
    expect(store.isLoggedIn()).toBe(true);

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    expect(TestBed.inject(AuthStore).token()).toBe('jwt-123');
  });

  it('rôles : hasRole et page d’accueil selon le métier', async () => {
    const done = store.login('a', 'b');
    http.expectOne('/api/auth/login').flush({ accessToken: 't', user: { ...user, roles: ['SUPERVISOR'] } });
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

  it('déconnexion : tout est effacé', async () => {
    const done = store.login('a', 'b');
    http.expectOne('/api/auth/login').flush({ accessToken: 't', user });
    await done;
    store.logout();
    expect(store.token()).toBeNull();
    expect(store.user()).toBeNull();
    expect(localStorage.getItem('qms.session')).toBeNull();
  });

  it('échec de connexion : message lisible, rien n’est gardé', async () => {
    const done = store.login('a', 'b');
    http.expectOne('/api/auth/login').flush({ message: 'E-mail ou mot de passe incorrect' }, { status: 401, statusText: 'Unauthorized' });
    await expect(done).rejects.toThrow('E-mail ou mot de passe incorrect');
    expect(store.isLoggedIn()).toBe(false);
  });
});
