import { Toaster } from '../../core/toast';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { LoginPage } from './login.page';
import { AuthStore } from '../../core/auth.store';
import { Api } from '../../core/api';
import { I18n } from '../../core/i18n';

describe('Connexion du personnel', () => {
  let fixture: ComponentFixture<LoginPage>;
  let el: HTMLElement;
  const auth = { login: vi.fn(), verifyOtp: vi.fn(), resendOtp: vi.fn(), homePath: vi.fn(() => '/agent'), isLoggedIn: vi.fn(() => false) };
  const api = { health: vi.fn() };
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
    localStorage.clear();
    api.health.mockReset().mockResolvedValue({ status: 'ok', database: 'up', mode: 'agency', time: '2026-12-29T09:41:00Z' });
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: AuthStore, useValue: auth }, { provide: Api, useValue: api }] });
    fixture = TestBed.createComponent(LoginPage);
    el = fixture.nativeElement;
    fixture.detectChanges();
  });

  it('porte la marque MonTour', () => {
    expect(el.textContent).toContain('MonTour');
    expect(el.textContent).not.toContain('QMS');
  });

  it('Français ou English : la page change aussitôt, et le choix sera enregistré sur le compte', () => {
    const english = [...el.querySelectorAll<HTMLButtonElement>('.lang button')].find((b) => b.textContent!.includes('English'))!;
    expect(english.getAttribute('aria-pressed')).toBe('false');
    english.click();
    fixture.detectChanges();
    expect(el.querySelector('h1')!.textContent).toContain('Sign in');
    expect(el.querySelector('label[for=email]')!.textContent).toContain('Work email');
    expect(el.querySelector<HTMLButtonElement>('button[type=submit]')!.textContent).toContain('Sign in');
    expect(english.getAttribute('aria-pressed')).toBe('true');
    expect(TestBed.inject(I18n).chosenBeforeLogin).toBe(true);
  });

  it('montre si le serveur de l’agence répond', async () => {
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid=server]')!.textContent).toContain('Serveur de l’agence joignable');
  });

  it('serveur injoignable : le dit, pour vérifier le réseau', async () => {
    api.health.mockReset().mockRejectedValue(new Error('réseau'));
    fixture = TestBed.createComponent(LoginPage);
    el = fixture.nativeElement;
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
    expect(el.querySelector('[data-testid=server]')!.textContent).toContain('Serveur injoignable');
  });

  it('mot de passe oublié : explique qui peut le réinitialiser', () => {
    const forgot = [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent!.includes('Mot de passe oublié'))!;
    expect(forgot.getAttribute('aria-expanded')).toBe('false');
    forgot.click();
    fixture.detectChanges();
    expect(forgot.getAttribute('aria-expanded')).toBe('true');
    expect(el.textContent).toContain('Demandez à votre administrateur');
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
    const code = el.querySelector<HTMLInputElement>('[data-testid=otp] input')!;
    expect(code.inputMode).toBe('numeric');
    expect(el.querySelector('input[type=password]')).toBeNull();
    auth.verifyOtp.mockResolvedValue({ roles: ['AGENT'] });
    const nav = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    fill('[data-testid=otp] input', '482 913');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    expect(auth.verifyOtp).toHaveBeenCalledWith('c'.repeat(43), '482913', false);
    expect(nav).toHaveBeenCalledWith('/agent');
  });

  const boxes = () => [...el.querySelectorAll<HTMLInputElement>('[data-testid=otp] input')];
  const typeIn = (i: number, v: string) => {
    boxes()[i].value = v;
    boxes()[i].dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };

  it('code : six cases, une par chiffre, sans case « poste de confiance »', async () => {
    await toCodeStep();
    expect(boxes()).toHaveLength(6);
    expect(boxes().every((b) => b.inputMode === 'numeric')).toBe(true);
    expect(boxes()[0].getAttribute('aria-label')).toBe('Chiffre 1 sur 6');
    expect(el.querySelector('input[type=checkbox]')).toBeNull();
    expect(el.textContent).not.toContain('Ne plus demander');
  });

  it('code : chaque chiffre passe à la case suivante ; une lettre est ignorée', async () => {
    await toCodeStep();
    typeIn(0, '4');
    expect(document.activeElement).toBe(boxes()[1]);
    typeIn(1, 'a');
    expect(boxes()[1].value).toBe('');
    expect(document.activeElement).toBe(boxes()[1]);
    typeIn(1, '8');
    expect(boxes().map((b) => b.value).join('')).toBe('48');
    expect(document.activeElement).toBe(boxes()[2]);
  });

  it('code : effacer une case vide revient à la précédente et l’efface', async () => {
    await toCodeStep();
    typeIn(0, '4');
    typeIn(1, '8');
    boxes()[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }));
    fixture.detectChanges();
    expect(document.activeElement).toBe(boxes()[1]);
    expect(boxes().map((b) => b.value).join('')).toBe('4');
  });

  it('code collé : réparti dans les six cases, puis transmis sans poste de confiance', async () => {
    await toCodeStep();
    const paste = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };
    paste.clipboardData = { getData: () => ' 482-913 ' };
    boxes()[0].dispatchEvent(paste);
    fixture.detectChanges();
    expect(paste.defaultPrevented).toBe(true);
    expect(boxes().map((b) => b.value)).toEqual(['4', '8', '2', '9', '1', '3']);
    auth.verifyOtp.mockResolvedValue({ roles: ['AGENT'] });
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    expect(auth.verifyOtp).toHaveBeenCalledWith('c'.repeat(43), '482913', false);
  });

  it('code refusé : message affiché, on peut réessayer', async () => {
    await toCodeStep();
    auth.verifyOtp.mockRejectedValue(new Error('Code incorrect. 4 essais restants.'));
    fill('[data-testid=otp] input', '000000');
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
