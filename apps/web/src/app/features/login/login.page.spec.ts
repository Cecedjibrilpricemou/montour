import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { LoginPage } from './login.page';
import { AuthStore } from '../../core/auth.store';

describe('Connexion du personnel', () => {
  let fixture: ComponentFixture<LoginPage>;
  let el: HTMLElement;
  const auth = { login: vi.fn(), homePath: vi.fn(() => '/agent'), isLoggedIn: vi.fn(() => false) };

  const fill = (sel: string, v: string) => {
    const i = el.querySelector<HTMLInputElement>(sel)!;
    i.value = v;
    i.dispatchEvent(new Event('input'));
  };

  beforeEach(() => {
    auth.login.mockReset();
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: AuthStore, useValue: auth }] });
    fixture = TestBed.createComponent(LoginPage);
    el = fixture.nativeElement;
    fixture.detectChanges();
  });

  it('connexion réussie : ouvre la page de son métier', async () => {
    auth.login.mockResolvedValue({ roles: ['AGENT'] });
    const nav = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    fill('input[type=email]', 'agent1@banque.demo');
    fill('input[type=password]', 'Demo#2026!');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    expect(auth.login).toHaveBeenCalledWith('agent1@banque.demo', 'Demo#2026!');
    expect(nav).toHaveBeenCalledWith('/agent');
  });

  it('échec : le message du serveur est affiché', async () => {
    auth.login.mockRejectedValue(new Error('E-mail ou mot de passe incorrect'));
    fill('input[type=email]', 'x@y.z');
    fill('input[type=password]', 'mauvais-mdp');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('[role=alert]')!.textContent).toContain('E-mail ou mot de passe incorrect');
  });
});
