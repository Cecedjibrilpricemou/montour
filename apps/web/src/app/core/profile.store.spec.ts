import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthStore } from './auth.store';
import { I18n } from './i18n';
import type { Profile } from './models';
import { ProfileStore } from './profile.store';

const user = { id: 'u1', email: 'agent1@banque.demo', fullName: 'Agent 1', roles: ['AGENT'], organizationId: 'o1', agencyId: 'a1', active: true };
const profile = (uiLanguage: 'fr' | 'en'): Profile => ({
  id: 'u1', email: 'agent1@banque.demo', fullName: 'Agent 1', roles: ['AGENT'], organizationId: 'o1', organizationName: 'Banque Démo',
  agencyId: 'a1', agencyName: 'Agence de Kaloum', hasPhoto: false, photoUpdatedAt: null, createdAt: '2026-12-01T00:00:00Z', brand: null, uiLanguage,
});

describe('ProfileStore : langue du compte', () => {
  let http: HttpTestingController;
  let i18n: I18n;
  let store: ProfileStore;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    i18n = TestBed.inject(I18n);
    store = TestBed.inject(ProfileStore);
  });
  afterEach(() => http.verify());

  const signIn = async (p: Profile) => {
    TestBed.inject(AuthStore).setUser(user as never);
    TestBed.tick();
    http.expectOne('/api/me').flush(p);
    await store.load();
  };

  it('à la connexion, la langue enregistrée sur le compte s’applique', async () => {
    await signIn(profile('en'));
    expect(i18n.lang()).toBe('en');
    expect(store.role()).toBe('Agent');
  });

  it('une langue choisie sur la page de connexion est enregistrée sur le compte', async () => {
    i18n.use('en');
    i18n.chosenBeforeLogin = true;
    TestBed.inject(AuthStore).setUser(user as never);
    TestBed.tick();
    http.expectOne('/api/me').flush(profile('fr'));
    await new Promise((r) => setTimeout(r));
    const put = http.expectOne('/api/me/language');
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual({ language: 'en' });
    put.flush(profile('en'));
    await store.load();
    expect(i18n.lang()).toBe('en');
    expect(i18n.chosenBeforeLogin).toBe(false);
  });

  it('changer de langue connecté : l’interface change aussitôt, puis le compte est mis à jour', async () => {
    await signIn(profile('fr'));
    const done = store.chooseLanguage('en');
    expect(i18n.lang()).toBe('en');
    http.expectOne('/api/me/language').flush(profile('en'));
    await done;
    expect(store.profile()?.uiLanguage).toBe('en');
    expect(store.role()).toBe('Agent');
  });

  it('le rôle affiché suit la langue', async () => {
    await signIn({ ...profile('fr'), roles: ['SUPERVISOR'] });
    expect(store.role()).toBe('Chef d’agence');
    i18n.use('en');
    expect(store.role()).toBe('Branch manager');
  });
});
