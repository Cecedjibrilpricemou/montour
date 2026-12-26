import { Toaster } from '../../core/toast';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { LoginPage } from './login.page';
import { AuthStore } from '../../core/auth.store';

describe('Connexion du personnel', () => {
  let fixture: ComponentFixture<LoginPage>;
  let el: HTMLElement;
  const auth = { login: vi.fn(), verifyOtp: vi.fn(), resendOtp: vi.fn(), homePath: vi.fn(() => '/agent'), isLoggedIn: vi.fn(() => false) };
  const challenge = { otpRequired: true, challenge: 'c'.repeat(43), email: 'a***1@banque.demo', expiresAt: '2026-12-26T10:10:00Z', resendInSeconds: 60, trustDays: 30 };

  const fill = (sel: string, v: string) => {
    const i = el.querySelector<HTMLInputElement>(sel)!;
    i.value = v;
    i.dispatchEvent(new Event('input'));
  };

  beforeEach(() => {
    auth.login.mockReset();
    auth.verifyOtp.mockReset();
    auth.resendOtp.mockReset();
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

  const toCodeStep = async () => {
    auth.login.mockResolvedValue(challenge);
    fill('input[type=email]', 'agent1@banque.demo');
    fill('input[type=password]', 'Demo#2026!');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();
  };

  it('code par e-mail : deuxième étape avec l’adresse masquée, puis ouverture de la page', async () => {
    await toCodeStep();
    expect(el.textContent).toContain('a***1@banque.demo');
    const code = el.querySelector<HTMLInputElement>('input[autocomplete=one-time-code]')!;
    expect(code.inputMode).toBe('numeric');
    expect(el.querySelector('input[type=password]')).toBeNull();
    auth.verifyOtp.mockResolvedValue({ roles: ['AGENT'] });
    const nav = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    fill('input[autocomplete=one-time-code]', '482 913');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    expect(auth.verifyOtp).toHaveBeenCalledWith('c'.repeat(43), '482913', false);
    expect(nav).toHaveBeenCalledWith('/agent');
  });

  it('poste de confiance : la case est proposée (30 jours) et transmise', async () => {
    await toCodeStep();
    const box = el.querySelector<HTMLInputElement>('input[type=checkbox]')!;
    expect(box.closest('label')!.textContent).toContain('30 jours');
    box.click();
    auth.verifyOtp.mockResolvedValue({ roles: ['AGENT'] });
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    fill('input[autocomplete=one-time-code]', '482913');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    expect(auth.verifyOtp).toHaveBeenCalledWith('c'.repeat(43), '482913', true);
  });

  it('code refusé : message affiché, on peut réessayer', async () => {
    await toCodeStep();
    auth.verifyOtp.mockRejectedValue(new Error('Code incorrect. 4 essais restants.'));
    fill('input[autocomplete=one-time-code]', '000000');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('[role=alert]')!.textContent).toContain('4 essais restants');
  });

  it('renvoi du code : bloqué pendant le décompte, puis possible', async () => {
    vi.useFakeTimers();
    try {
      auth.login.mockResolvedValue(challenge);
      fill('input[type=email]', 'agent1@banque.demo');
      fill('input[type=password]', 'Demo#2026!');
      el.querySelector('form')!.dispatchEvent(new Event('submit'));
      await vi.advanceTimersByTimeAsync(0);
      fixture.detectChanges();
      const resend = () => [...el.querySelectorAll('button')].find((b) => b.textContent!.includes('Renvoyer'))!;
      expect(resend().disabled).toBe(true);
      expect(resend().textContent).toContain('60 s');
      await vi.advanceTimersByTimeAsync(60_000);
      fixture.detectChanges();
      expect(resend().disabled).toBe(false);
      auth.resendOtp.mockResolvedValue({ expiresAt: 'x', resendInSeconds: 60 });
      resend().click();
      await vi.advanceTimersByTimeAsync(0);
      fixture.detectChanges();
      expect(auth.resendOtp).toHaveBeenCalledWith('c'.repeat(43));
      expect(TestBed.inject(Toaster).items().map((t) => `${t.title} — ${t.text}`)[0]).toMatch(/^Nouveau code envoyé — À .+\. Le précédent ne fonctionne plus\.$/);
      expect(resend().disabled).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('changer de compte : retour à la première étape', async () => {
    await toCodeStep();
    [...el.querySelectorAll('button')].find((b) => b.textContent!.includes('Changer de compte'))!.click();
    fixture.detectChanges();
    expect(el.querySelector('input[type=password]')).not.toBeNull();
  });
});
