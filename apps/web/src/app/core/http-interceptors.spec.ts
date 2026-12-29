import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { authInterceptor, deviceInterceptor } from './http-interceptors';
import { AuthStore } from './auth.store';
import { DeviceStore } from './device.store';
import { Toaster } from './toast';

const user = {
  id: 'u1', email: 'a@b.gn', fullName: 'A', roles: ['AGENT' as const], organizationId: 'o1', agencyId: 'a1', active: true,
};

describe('Intercepteurs HTTP', () => {
  let http: HttpClient;
  let ctrl: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor, deviceInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpClient);
    ctrl = TestBed.inject(HttpTestingController);
  });
  afterEach(() => ctrl.verify());

  it('aucun jeton dans les en-têtes : la session voyage dans le cookie HttpOnly', () => {
    TestBed.inject(AuthStore).setUser(user);
    http.get('/api/agent/current').subscribe();
    expect(ctrl.expectOne('/api/agent/current').request.headers.has('Authorization')).toBe(false);
  });

  it('ajoute le jeton d’équipement si la borne est appairée', () => {
    TestBed.inject(DeviceStore).pair('device-tok');
    http.post('/api/agencies/a1/tickets', {}).subscribe();
    expect(ctrl.expectOne('/api/agencies/a1/tickets').request.headers.get('X-Device-Token')).toBe('device-tok');
  });

  it('session expirée (401) : déconnexion et retour à la page de connexion', () => {
    const auth = TestBed.inject(AuthStore);
    auth.setUser(user);
    const nav = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    http.get('/api/agent/current').subscribe({ error: () => undefined });
    ctrl.expectOne('/api/agent/current').flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(auth.isLoggedIn()).toBe(false);
    expect(nav).toHaveBeenCalledWith('/connexion');
    expect(TestBed.inject(Toaster).items().map((t) => t.title)).toEqual(['Session terminée']);
  });

  it('401 sans être connecté (borne, écran) : pas de redirection', () => {
    const nav = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    http.get('/api/auth/me').subscribe({ error: () => undefined });
    ctrl.expectOne('/api/auth/me').flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(nav).not.toHaveBeenCalled();
  });

  it("n'ajoute rien aux requêtes hors API", () => {
    TestBed.inject(DeviceStore).pair('device-tok');
    http.get('/assets/x.json').subscribe();
    expect(ctrl.expectOne('/assets/x.json').request.headers.has('X-Device-Token')).toBe(false);
  });
});
