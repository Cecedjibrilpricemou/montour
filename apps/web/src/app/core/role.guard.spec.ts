import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, UrlTree, type ActivatedRouteSnapshot, type RouterStateSnapshot } from '@angular/router';
import type { Role } from '@qms/shared';
import { routes } from '../app.routes';
import { AuthStore } from './auth.store';
import { roleGuard } from './role.guard';

/** Garde de la page `path` dans les routes de l'application, pour l'utilisateur donné. */
function visit(path: string, roles: Role[] | null): true | string {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [provideRouter([])] });
  if (roles)
    TestBed.inject(AuthStore).setUser({
      id: 'u1', email: 'u@b.gn', fullName: 'U', roles, organizationId: roles.includes('SUPER_ADMIN') ? null : 'o1', agencyId: null, active: true,
    });
  const route = routes.find((r) => r.path === '' && r.children)!.children!.find((c) => c.path === path)!;
  const guard = route.canActivate![0] as ReturnType<typeof roleGuard>;
  const res = TestBed.runInInjectionContext(() => guard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot));
  return res instanceof UrlTree ? TestBed.inject(Router).serializeUrl(res) : (res as true);
}

describe('Accès aux pages selon le rôle', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('super-administrateur (éditeur) : ses clients et son profil seulement', () => {
    expect(visit('clients', ['SUPER_ADMIN'])).toBe(true);
    expect(visit('profil', ['SUPER_ADMIN'])).toBe(true);
    for (const page of ['supervision', 'admin', 'agent']) {
      TestBed.resetTestingModule();
      expect(visit(page, ['SUPER_ADMIN'])).toBe('/clients');
    }
  });

  it('le personnel du client n’ouvre pas la page Clients', () => {
    expect(visit('clients', ['ADMIN'])).toBe('/admin');
    TestBed.resetTestingModule();
    expect(visit('clients', ['AGENT'])).toBe('/agent');
  });

  it('les rôles du client gardent leurs pages', () => {
    expect(visit('admin', ['ADMIN'])).toBe(true);
    TestBed.resetTestingModule();
    expect(visit('supervision', ['SUPERVISOR'])).toBe(true);
    TestBed.resetTestingModule();
    expect(visit('agent', ['AGENT'])).toBe(true);
  });

  it('sans session : retour à la connexion', () => {
    expect(visit('admin', null)).toBe('/connexion');
  });
});
