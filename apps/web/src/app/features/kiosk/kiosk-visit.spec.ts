import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { KioskPage, IDLE_MS } from './kiosk.page';
import { TicketPrinter } from '../../core/ticket-printer';
import { KioskVoice, visitArrivedPhrase, visitScanPhrase } from '../../core/kiosk-voice';
import { QrScanner } from '../../core/qr-scanner';
import type { KioskConfig } from '../../core/models';

const CONFIG: KioskConfig = {
  agencyId: 'a1',
  agencyName: 'Agence de Kaloum',
  services: [{ id: 's-c', prefix: 'C', name: { fr: 'Caisse' }, icon: 'cash', color: '#1f6feb' }],
  priorities: ['NORMAL'],
  languages: ['fr', 'sus'],
};
const CHECK_IN = '/api/agencies/a1/kiosk/visits/check-in';

/**
 * Borne, « J'ai un rendez-vous » (slide 8) : le visiteur scanne le QR code de son e-mail devant la
 * caméra, le passe au lecteur, ou tape son code au clavier de l'écran ; la personne visitée est
 * prévenue.
 */
describe('Borne : j’ai un rendez-vous', () => {
  let fixture: ComponentFixture<KioskPage>;
  let http: HttpTestingController;
  let el: HTMLElement;
  let scanned: ((text: string) => void) | undefined;
  const stop = vi.fn();
  const scanner = { start: vi.fn() };
  const voice = { speak: vi.fn(), stop: vi.fn(), use: vi.fn() };

  const flush = async () => {
    await Promise.resolve();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const button = (label: string | RegExp) => {
    const btn = [...el.querySelectorAll('button')].find((b) =>
      typeof label === 'string' ? b.textContent?.trim() === label || b.getAttribute('aria-label') === label : label.test(b.textContent ?? ''),
    );
    if (!btn) throw new Error(`Bouton « ${label} » introuvable dans : ${el.textContent}`);
    return btn;
  };
  const click = async (label: string | RegExp) => {
    button(label).click();
    await flush();
  };
  const typeOnScreen = async (code: string) => {
    for (const ch of code) await click(ch);
  };
  const display = () => el.querySelector('[data-testid=visit-code]')?.textContent?.replace(/\s+/g, '') ?? '';

  beforeEach(async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    scanned = undefined;
    stop.mockClear();
    voice.speak.mockClear();
    scanner.start.mockReset().mockImplementation(async (_video: HTMLVideoElement, onCode: (t: string) => void) => {
      scanned = onCode;
      return stop;
    });
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: TicketPrinter, useValue: { print: vi.fn() } },
        { provide: KioskVoice, useValue: voice },
        { provide: QrScanner, useValue: scanner },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(KioskPage);
    fixture.componentRef.setInput('agencyId', 'a1');
    el = fixture.nativeElement;
    fixture.detectChanges();
    http.expectOne('/api/agencies/a1/kiosk').flush(CONFIG);
    http.expectOne('/api/agencies/a1/brand').flush({ color: null, accent: null });
    await flush();
  });

  afterEach(() => {
    http.verify();
    vi.useRealTimers();
  });

  const open = async () => {
    await click(/J’ai un rendez-vous/);
    await flush();
  };

  it('accueil : « J’ai un rendez-vous » à côté des langues ; l’écran propose les deux façons', async () => {
    expect(button(/J’ai un rendez-vous/)).toBeTruthy();
    await open();
    expect(el.querySelector('h1')?.textContent).toContain('J’ai un rendez-vous');
    expect(el.textContent).toContain('Scannez votre QR code');
    expect(el.textContent).toContain('Ou tapez votre code');
    expect(scanner.start).toHaveBeenCalledTimes(1);
    expect(scanner.start.mock.calls[0][0]).toBeInstanceOf(HTMLVideoElement);
    expect(voice.speak).toHaveBeenCalledWith(visitScanPhrase());
  });

  it('code tapé à l’écran : affiché par groupes de 4, « Valider » une fois complet ; la personne visitée est prévenue', async () => {
    await open();
    expect(button(/Valider/).disabled).toBe(true);
    await typeOnScreen('K7MP2QX');
    expect(display()).toBe('K7MP-2QX');
    expect(button(/Valider/).disabled).toBe(true);
    await click('Effacer');
    await typeOnScreen('XA');
    expect(display()).toBe('K7MP-2QXA');
    await click(/Valider/);
    const req = http.expectOne(CHECK_IN);
    expect(req.request.body).toEqual({ code: 'K7MP2QXA' });
    req.flush({ visitorName: 'Alpha Bah', hostName: 'Mariama Diallo', status: 'ARRIVED' });
    await flush();
    expect(el.textContent).toContain('Bienvenue, Alpha Bah');
    expect(el.textContent).toContain('Nous avons prévenu Mariama Diallo de votre arrivée');
    expect(voice.speak).toHaveBeenLastCalledWith(visitArrivedPhrase('Mariama Diallo'));
    expect(stop).toHaveBeenCalled();
    await click(/Terminé/);
    expect(el.textContent).toContain('Bienvenue');
    expect(button(/J’ai un rendez-vous/)).toBeTruthy();
  });

  it('QR code présenté à la caméra : envoyé aussitôt', async () => {
    await open();
    scanned!('K7MP-2QXA');
    await flush();
    const req = http.expectOne(CHECK_IN);
    expect(req.request.body).toEqual({ code: 'K7MP2QXA' });
    req.flush({ visitorName: 'Alpha Bah', hostName: 'Mariama Diallo', status: 'ARRIVED' });
    await flush();
    expect(el.textContent).toContain('Bienvenue, Alpha Bah');
  });

  it('lecteur de QR code branché (il « tape » le code puis Entrée) : envoyé aussitôt', async () => {
    await open();
    for (const key of [...'k7mp-2qxa', 'Enter']) el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    await flush();
    expect(http.expectOne(CHECK_IN).request.body).toEqual({ code: 'K7MP2QXA' });
  });

  it('code refusé : le message du serveur s’affiche, le visiteur peut corriger ou aller à l’accueil', async () => {
    await open();
    await typeOnScreen('K7MP2QXA');
    await click(/Valider/);
    http
      .expectOne(CHECK_IN)
      .flush(
        { message: 'Ce rendez-vous est prévu le lundi 28 décembre 2026 à 15:00 : présentez-vous ce jour-là.' },
        { status: 400, statusText: 'Bad Request' },
      );
    await flush();
    expect(el.querySelector('[role=alert]')?.textContent).toContain('présentez-vous ce jour-là');
    expect(el.textContent).toContain('adressez-vous à l’accueil');
    expect(stop).not.toHaveBeenCalled();
    // Le même QR code relu juste après n'est pas renvoyé en boucle.
    scanned!('K7MP-2QXA');
    await flush();
    http.expectNone(CHECK_IN);
  });

  it('sans caméra : le clavier de l’écran reste disponible', async () => {
    scanner.start.mockResolvedValueOnce(null);
    await open();
    expect(el.textContent).toContain('Caméra indisponible');
    await typeOnScreen('K7MP2QXA');
    expect(button(/Valider/).disabled).toBe(false);
  });

  it('« Retour » ou 30 s sans action : retour à l’accueil, caméra éteinte', async () => {
    await open();
    await click(/Retour/);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(button(/J’ai un rendez-vous/)).toBeTruthy();
    await open();
    await vi.advanceTimersByTimeAsync(IDLE_MS + 10);
    await flush();
    expect(stop).toHaveBeenCalledTimes(2);
    expect(button(/J’ai un rendez-vous/)).toBeTruthy();
  });
});
