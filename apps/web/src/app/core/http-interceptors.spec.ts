import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { authInterceptor, deviceInterceptor } from './http-interceptors';
import { AuthStore } from './auth.store';
import { DeviceStore } from './device.store';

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

  it('ajoute le jeton de session aux appels de l’API', () => {
    TestBed.inject(AuthStore).setSession('jwt-1', null);
    http.get('/api/agent/current').subscribe();
    expect(ctrl.expectOne('/api/agent/current').request.headers.get('Authorization')).toBe('Bearer jwt-1');
  });

  it('ajoute le jeton d’équipement si la borne est appairée', () => {
    TestBed.inject(DeviceStore).pair('device-tok');
    http.post('/api/agencies/a1/tickets', {}).subscribe();
    expect(ctrl.expectOne('/api/agencies/a1/tickets').request.headers.get('X-Device-Token')).toBe('device-tok');
  });

  it('session expirée (401) : déconnexion et retour à la page de connexion', () => {
    const auth = TestBed.inject(AuthStore);
    auth.setSession('jwt-1', null);
    const nav = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    http.get('/api/agent/current').subscribe({ error: () => undefined });
    ctrl.expectOne('/api/agent/current').flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(auth.token()).toBeNull();
    expect(nav).toHaveBeenCalledWith('/connexion');
  });

  it("n'ajoute rien aux requêtes hors API", () => {
    TestBed.inject(AuthStore).setSession('jwt-1', null);
    http.get('/assets/x.json').subscribe();
    expect(ctrl.expectOne('/assets/x.json').request.headers.has('Authorization')).toBe(false);
  });
});
