import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { Toaster, TOAST_DURATION } from '../core/toast';
import { Toasts } from './toasts';

describe('Notifications passagères (toasts)', () => {
  let toaster: Toaster;
  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({});
    toaster = TestBed.inject(Toaster);
    toaster.clear();
  });
  afterEach(() => vi.useRealTimers());

  function mount() {
    const f = TestBed.createComponent(Toasts);
    f.detectChanges();
    const el: HTMLElement = f.nativeElement;
    return { f, el, render: () => f.detectChanges() };
  }

  it('affiche titre et détail, avec la sorte annoncée aux lecteurs d’écran', () => {
    const { el, render } = mount();
    toaster.success('Compte créé', 'Accès envoyé à awa@banque.gn.');
    render();
    const t = el.querySelector('[data-testid="toast"]')!;
    expect(t.getAttribute('data-kind')).toBe('success');
    expect(t.textContent).toContain('Réussi :');
    expect(t.textContent).toContain('Compte créé');
    expect(t.textContent).toContain('Accès envoyé à awa@banque.gn.');
  });

  it('posées en bas de l’écran : elles ne cachent pas les boutons d’action en haut des pages', () => {
    const { el } = mount();
    const stack = getComputedStyle(el.querySelector<HTMLElement>('.stack')!);
    expect(stack.position).toBe('fixed');
    expect(stack.bottom).toMatch(/clamp|rem|px/);
    expect(['', 'auto']).toContain(stack.top);
  });

  it('erreurs dans une région « alert » (annoncées tout de suite), le reste dans une région « polite »', () => {
    const { el, render } = mount();
    toaster.error('Compte non créé', 'Adresse déjà utilisée.');
    toaster.info('Lien copié');
    render();
    expect(el.querySelector('[role="alert"]')!.textContent).toContain('Compte non créé');
    expect(el.querySelector('[aria-live="polite"]')!.textContent).toContain('Lien copié');
    expect(el.querySelector('[aria-live="polite"]')!.textContent).not.toContain('Compte non créé');
  });

  it('se ferme seule après sa durée ; une erreur reste plus longtemps qu’un succès', () => {
    toaster.success('Enregistré');
    toaster.error('Échec');
    vi.advanceTimersByTime(TOAST_DURATION.success + 1);
    expect(toaster.items().map((t) => t.title)).toEqual(['Échec']);
    vi.advanceTimersByTime(TOAST_DURATION.error);
    expect(toaster.items()).toEqual([]);
    expect(TOAST_DURATION.error).toBeGreaterThan(TOAST_DURATION.success);
  });

  it('la croix ferme la notification', () => {
    const { el, render } = mount();
    toaster.success('Enregistré');
    render();
    el.querySelector<HTMLButtonElement>('button[aria-label="Fermer la notification"]')!.click();
    render();
    expect(el.querySelector('[data-testid="toast"]')).toBeNull();
  });

  it('survol ou focus : le compte à rebours s’arrête, puis reprend où il en était', () => {
    const { el, render } = mount();
    toaster.success('Enregistré');
    render();
    vi.advanceTimersByTime(3_000);
    const t = el.querySelector('[data-testid="toast"]')!;
    t.dispatchEvent(new Event('mouseenter'));
    vi.advanceTimersByTime(60_000);
    expect(toaster.items()).toHaveLength(1);
    t.dispatchEvent(new Event('mouseleave'));
    vi.advanceTimersByTime(TOAST_DURATION.success - 3_000 + 1);
    expect(toaster.items()).toHaveLength(0);
  });

  it('le même message n’est pas empilé : sa durée repart', () => {
    toaster.error('Serveur injoignable');
    vi.advanceTimersByTime(TOAST_DURATION.error - 1_000);
    toaster.error('Serveur injoignable');
    expect(toaster.items()).toHaveLength(1);
    vi.advanceTimersByTime(2_000);
    expect(toaster.items()).toHaveLength(1);
  });

  it('quatre au plus : la plus ancienne laisse la place', () => {
    for (const n of [1, 2, 3, 4, 5]) toaster.info(`Message ${n}`);
    expect(toaster.items().map((t) => t.title)).toEqual(['Message 2', 'Message 3', 'Message 4', 'Message 5']);
  });

  it('échec d’une requête : le message du serveur en détail, sinon une consigne réseau', () => {
    toaster.failure('Agence non créée', new HttpErrorResponse({ status: 409, error: { message: 'Code déjà utilisé chez ce client' } }));
    toaster.failure('Agence non créée', new HttpErrorResponse({ status: 0 }));
    expect(toaster.items().map((t) => t.text)).toEqual([
      'Code déjà utilisé chez ce client',
      'Le serveur ne répond pas. Vérifiez la connexion puis réessayez.',
    ]);
  });
});
