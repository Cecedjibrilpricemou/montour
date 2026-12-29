import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { DisplayPage } from './display.page';
import { SOCKET_FACTORY } from '../../core/realtime';
import { Announcer } from '../../core/announcer';
import { DeviceStore } from '../../core/device.store';
import { FakeSocket, fakeSocketFactory } from '../../../testing/fake-socket';
import type { DisplayState } from '../../core/models';

const call = (n: number, counter = 'Guichet 1') => ({
  ticketId: `t${n}`,
  number: `C-${String(n).padStart(3, '0')}`,
  counterLabel: counter,
  serviceName: 'Caisse',
  calledAt: `2026-12-26T10:0${n}:00Z`,
  callCount: 1,
});

describe("Grand écran d'appel (slides 6 et 12)", () => {
  let fixture: ComponentFixture<DisplayPage>;
  let http: HttpTestingController;
  let el: HTMLElement;
  let sockets: FakeSocket[];
  const announcer = { announce: vi.fn() };

  const flush = async () => {
    await Promise.resolve();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  const setup = async (state: DisplayState, deviceToken?: string) => {
    sockets = [];
    announcer.announce.mockClear();
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SOCKET_FACTORY, useValue: fakeSocketFactory(sockets) },
        { provide: Announcer, useValue: announcer },
      ],
    });
    if (deviceToken) TestBed.inject(DeviceStore).pair(deviceToken);
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(DisplayPage);
    fixture.componentRef.setInput('agencyId', 'a1');
    el = fixture.nativeElement;
    fixture.detectChanges();
    http.expectOne('/api/agencies/a1/display').flush(state);
    await flush();
  };

  afterEach(() => {
    for (const r of http.match('/api/agencies/a1/brand')) r.flush({ color: null, accent: null });
    http.verify();
  });

  it('affiche le dernier appel en grand et les derniers appels', async () => {
    await setup({ current: call(5, 'Guichet 3'), recent: [call(5, 'Guichet 3'), call(4), call(3), call(2), call(1)] });
    const current = el.querySelector('[data-testid="current"]')!;
    expect(current.textContent).toContain('C-005');
    expect(current.textContent).toContain('Guichet 3');
    const rows = el.querySelectorAll('[data-testid="recent"] li');
    expect(rows).toHaveLength(4);
    expect(rows[0].textContent).toContain('C-004');
  });

  it("aucun appel : message d'attente", async () => {
    await setup({ current: null, recent: [] });
    expect(el.textContent).toContain('Aucun numéro appelé pour le moment');
  });

  it('nouvel appel en temps réel : mis en évidence et annoncé', async () => {
    await setup({ current: call(1), recent: [call(1)] });
    sockets[0].serverEmit('connect');
    http.expectOne('/api/agencies/a1/display').flush({ current: call(1), recent: [call(1)] });
    await flush();

    sockets[0].serverEmit('ticket.called', call(2, 'Guichet 2'));
    await flush();
    expect(el.querySelector('[data-testid="current"]')!.textContent).toContain('C-002');
    expect(el.querySelector('[data-testid="recent"]')!.textContent).toContain('C-001');
    expect(announcer.announce).toHaveBeenCalledWith(expect.objectContaining({ number: 'C-002', counterLabel: 'Guichet 2' }));
  });

  it('rappel du même numéro : annoncé à nouveau, pas de doublon dans la liste', async () => {
    await setup({ current: call(2), recent: [call(2), call(1)] });
    sockets[0].serverEmit('ticket.called', { ...call(1), callCount: 2 });
    await flush();
    const numbers = [...el.querySelectorAll('[data-testid="recent"] li')].map((li) => li.textContent);
    expect(numbers.filter((t) => t?.includes('C-001'))).toHaveLength(0);
    expect(el.querySelector('[data-testid="current"]')!.textContent).toContain('C-001');
    expect(announcer.announce).toHaveBeenCalledTimes(1);
  });

  it("garde au plus 5 appels (le courant et les 4 précédents)", async () => {
    await setup({ current: call(5), recent: [call(5), call(4), call(3), call(2), call(1)] });
    sockets[0].serverEmit('ticket.called', call(6));
    await flush();
    expect(el.querySelectorAll('[data-testid="recent"] li')).toHaveLength(4);
    expect(el.textContent).not.toContain('C-001');
  });

  it('appel d’un ticket pris en anglais : service et consigne en anglais, lettre à la couleur du service', async () => {
    const en = { ...call(7, 'Guichet 3'), serviceName: 'Cash desk', serviceColor: '#1f6feb', language: 'en' };
    await setup({ current: en, recent: [en, call(6)] });
    const current = el.querySelector<HTMLElement>('[data-testid="current"]')!;
    expect(current.getAttribute('lang')).toBe('en');
    expect(current.textContent).toContain('Cash desk');
    expect(current.textContent).toContain('Please go to');
    expect(current.querySelector('app-flaps')!.getAttribute('aria-label')).toBe('C-007');
    const letter = current.querySelector<HTMLElement>('.letter')!;
    expect(letter.textContent!.trim()).toBe('C');
    expect(letter.style.getPropertyValue('--tile')).toBe('#1f6feb');
    // l'appel suivant, en français
    sockets[0].serverEmit('ticket.called', call(8, 'Guichet 2'));
    await flush();
    expect(el.querySelector('[data-testid="current"]')!.textContent).toContain('Rendez-vous au');
    expect(el.querySelector('[data-testid="current"]')!.getAttribute('lang')).toBe('fr');
  });

  it('écran en français et en anglais : appels précédents, aucun appel', async () => {
    await setup({ current: null, recent: [] });
    expect(el.textContent).toContain('No number called yet');
    expect(el.querySelector('.history h2')!.textContent).toContain('Previous calls');
  });

  it('bandeau : agence et personnes en attente par service, rechargé quand la file change', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await setup({ current: null, recent: [], agencyName: 'Agence de Kaloum', waiting: [{ prefix: 'C', color: '#1f6feb', count: 5 }, { prefix: 'K', color: '#bf8700', count: 0 }] });
      expect(el.querySelector('.agency')!.textContent).toContain('Agence de Kaloum');
      const chips = () => [...el.querySelectorAll('[data-testid="waiting"] .w')].map((w) => w.textContent!.replace(/\s+/g, ''));
      expect(chips()).toEqual(['C5', 'K0']);
      sockets[0].serverEmit('queue.changed', { agencyId: 'a1' });
      sockets[0].serverEmit('queue.changed', { agencyId: 'a1' });
      await vi.advanceTimersByTimeAsync(600);
      http.expectOne('/api/agencies/a1/display').flush({ current: null, recent: [], agencyName: 'Agence de Kaloum', waiting: [{ prefix: 'C', color: '#1f6feb', count: 6 }, { prefix: 'K', color: '#bf8700', count: 1 }] });
      await flush();
      expect(chips()).toEqual(['C6', 'K1']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('connexion par jeton si l’écran est appairé, sinon par agence', async () => {
    await setup({ current: null, recent: [] }, 'tok-ecran');
    expect(sockets[0].auth).toEqual({ deviceToken: 'tok-ecran' });
    TestBed.resetTestingModule();
    await setup({ current: null, recent: [] });
    expect(sockets[0].auth).toEqual({ agencyId: 'a1' });
  });

  it('connexion perdue : signalée à l’écran', async () => {
    await setup({ current: null, recent: [] });
    sockets[0].serverEmit('connect');
    http.expectOne('/api/agencies/a1/display').flush({ current: null, recent: [] });
    await flush();
    expect(el.querySelector('[data-testid="offline"]')).toBeNull();
    sockets[0].serverEmit('disconnect');
    await flush();
    expect(el.querySelector('[data-testid="offline"]')).not.toBeNull();
  });
});
