import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from './app.routes';
import { AuthStore } from './core/auth.store';
import { SOCKET_FACTORY } from './core/realtime';
import { fakeSocketFactory } from '../testing/fake-socket';
import type { Role } from '@qms/shared';

describe('Routes et accès par rôle', () => {
  let harness: RouterTestingHarness;

  const as = (roles: Role[]) =>
    TestBed.inject(AuthStore).setUser({
      id: 'u1',
      email: 'x@y.z',
      fullName: 'X',
      roles,
      organizationId: 'o1',
      agencyId: 'a1',
      active: true,
    });
  const url = () => TestBed.inject(Router).url;

  beforeEach(async () => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes, withComponentInputBinding()),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SOCKET_FACTORY, useValue: fakeSocketFactory([]) },
      ],
    });
    harness = await RouterTestingHarness.create();
  });

  it('sans connexion : le poste agent renvoie vers la connexion', async () => {
    await harness.navigateByUrl('/agent');
    expect(url()).toBe('/connexion');
  });

  it('borne et écrans sont publics (protégés côté serveur par le jeton d’équipement)', async () => {
    await harness.navigateByUrl('/borne/a1');
    expect(url()).toBe('/borne/a1');
    await harness.navigateByUrl('/ecran/a1');
    expect(url()).toBe('/ecran/a1');
    await harness.navigateByUrl('/ecran/a1/guichet/c1');
    expect(url()).toBe('/ecran/a1/guichet/c1');
  });

  it('la page de réponse de l’e-mail est publique : le jeton du lien suffit', async () => {
    await harness.navigateByUrl('/visite/jeton-de-reponse-0123456789abcdef?choix=recevoir');
    expect(url()).toBe('/visite/jeton-de-reponse-0123456789abcdef?choix=recevoir');
  });

  it('un agent connecté va au poste agent', async () => {
    as(['AGENT']);
    await harness.navigateByUrl('/agent');
    expect(url()).toBe('/agent');
  });

  it("un agent n'accède pas à la supervision : renvoyé à son poste", async () => {
    as(['AGENT']);
    await harness.navigateByUrl('/supervision');
    expect(url()).toBe('/agent');
  });

  it("l'accueil accède à la supervision", async () => {
    as(['RECEPTION']);
    await harness.navigateByUrl('/supervision');
    expect(url()).toBe('/supervision');
  });

  it("l'accueil des visiteurs : pour l'accueil et l'encadrement, pas pour un agent", async () => {
    as(['AGENT']);
    await harness.navigateByUrl('/accueil-visiteurs');
    expect(url()).toBe('/agent');
    as(['RECEPTION']);
    await harness.navigateByUrl('/accueil-visiteurs');
    expect(url()).toBe('/accueil-visiteurs');
  });

  it("le chef d'agence n'accède pas à l'administration", async () => {
    as(['SUPERVISOR']);
    await harness.navigateByUrl('/admin');
    expect(url()).toBe('/supervision');
  });

  it("l'administrateur accède à l'administration", async () => {
    as(['ADMIN']);
    await harness.navigateByUrl('/admin');
    expect(url()).toBe('/admin');
  });

  it('l’écran des clients est réservé au super-administrateur', async () => {
    as(['ADMIN']);
    await harness.navigateByUrl('/clients');
    expect(url()).toBe('/admin');
    as(['SUPER_ADMIN']);
    await harness.navigateByUrl('/clients');
    expect(url()).toBe('/clients');
  });

  it('une adresse inconnue ramène à la connexion', async () => {
    await harness.navigateByUrl('/nimporte-quoi');
    expect(url()).toBe('/connexion');
  });
});
