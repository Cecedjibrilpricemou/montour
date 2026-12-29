import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { GUINEA_PHONE_ERROR } from '@qms/shared';
import { KioskPage, IDLE_MS } from './kiosk.page';
import { TicketPrinter } from '../../core/ticket-printer';
import { KioskVoice, walkInHostPhrase, walkInNamePhrase, walkInSentPhrase } from '../../core/kiosk-voice';
import { QrScanner } from '../../core/qr-scanner';
import type { KioskConfig } from '../../core/models';

const CONFIG: KioskConfig = {
  agencyId: 'a1',
  agencyName: 'Agence de Kaloum',
  services: [{ id: 's-c', prefix: 'C', name: { fr: 'Caisse' }, icon: 'cash', color: '#1f6feb' }],
  priorities: ['NORMAL'],
  languages: ['fr'],
};
const HOSTS = '/api/agencies/a1/kiosk/hosts';
const WALK_IN = '/api/agencies/a1/kiosk/visits/walk-in';
const PEOPLE = [
  { id: 'u1', fullName: 'Mariama Diallo' },
  { id: 'u2', fullName: 'Mamadou Camara' },
  { id: 'u3', fullName: 'Ibrahima Soumah' },
];

/**
 * Borne, « Je viens voir quelqu'un » : le visiteur sans rendez-vous choisit la personne demandée,
 * donne son nom, son téléphone et le motif ; la personne est prévenue et répond (recevoir,
 * patienter, refuser) ; l'accueil transmet la réponse.
 */
describe('Borne : je viens voir quelqu’un (sans rendez-vous)', () => {
  let fixture: ComponentFixture<KioskPage>;
  let http: HttpTestingController;
  let el: HTMLElement;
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
  /** Touches de l'écran : une lettre par touche, « Espace » pour l'espace. */
  const typeOnScreen = async (text: string) => {
    for (const ch of text) await click(ch === ' ' ? 'Espace' : ch);
  };
  const field = () => el.querySelector('[data-testid=walkin-field]')?.textContent?.trim() ?? '';
  const results = () => [...el.querySelectorAll('[data-testid=host]')].map((b) => b.textContent?.trim());
  const h1 = () => el.querySelector('h1')?.textContent?.trim();

  beforeEach(async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    voice.speak.mockClear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: TicketPrinter, useValue: { print: vi.fn() } },
        { provide: KioskVoice, useValue: voice },
        { provide: QrScanner, useValue: { start: vi.fn(async () => null) } },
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

  const open = async (people = PEOPLE) => {
    await click(/Je viens voir quelqu’un/);
    http.expectOne(HOSTS).flush(people);
    await flush();
  };
  /** Jusqu'au récapitulatif : Mariama Diallo, Alpha Bah, 622-00-00-02, Réunion. */
  const fillAll = async () => {
    await open();
    await click('Mariama Diallo');
    await typeOnScreen('ALPHA BAH');
    await click(/Continuer/);
    await typeOnScreen('622000002');
    await click(/Continuer/);
    await click('Réunion');
    await click(/Continuer/);
  };

  it('accueil : « Je viens voir quelqu’un » à côté de « J’ai un rendez-vous » ; la liste des personnes s’affiche', async () => {
    expect(button(/J’ai un rendez-vous/)).toBeTruthy();
    expect(button(/Je viens voir quelqu’un/).textContent).toContain('I’m here to see someone');
    await open();
    expect(h1()).toBe('Qui venez-vous voir ?');
    expect(el.textContent).toContain('Étape 1 sur 4');
    expect(results()).toEqual(['Mariama Diallo', 'Mamadou Camara', 'Ibrahima Soumah']);
    expect(voice.speak).toHaveBeenCalledWith(walkInHostPhrase());
  });

  it('recherche au clavier de l’écran : début du prénom ou du nom, sans tenir compte des accents', async () => {
    await open();
    await typeOnScreen('MA');
    expect(field()).toBe('MA');
    expect(results()).toEqual(['Mariama Diallo', 'Mamadou Camara']);
    await click('Espace');
    await typeOnScreen('C');
    expect(results()).toEqual(['Mamadou Camara']);
    for (let i = 0; i < 4; i++) await click('Effacer');
    expect(field()).toBe('');
    await typeOnScreen('SOUMAH');
    expect(results()).toEqual(['Ibrahima Soumah']);
    await typeOnScreen('X');
    expect(results()).toEqual([]);
    expect(el.textContent).toContain('Personne ne porte ce nom dans cette agence');
  });

  it('parcours complet : nom mis en forme, téléphone +224, motif ; la personne est prévenue', async () => {
    await open();
    await click('Mariama Diallo');
    expect(h1()).toBe('Votre prénom et votre nom');
    expect(el.textContent).toContain('Étape 2 sur 4');
    expect(voice.speak).toHaveBeenLastCalledWith(walkInNamePhrase());
    await typeOnScreen('ALPHA BAH');
    expect(field()).toBe('Alpha Bah');
    await click(/Continuer/);

    expect(h1()).toBe('Votre numéro de téléphone');
    await typeOnScreen('622000002');
    expect(field()).toBe('+224 622-00-00-02');
    await click(/Continuer/);

    expect(h1()).toBe('Pourquoi venez-vous ?');
    await click('Réunion');
    expect(field()).toBe('Réunion');
    await click(/Continuer/);

    expect(h1()).toBe('Vérifiez avant de prévenir');
    const summary = el.querySelector('[data-testid=summary]')?.textContent ?? '';
    for (const t of ['Mariama Diallo', 'Alpha Bah', '+224 622-00-00-02', 'Réunion']) expect(summary).toContain(t);
    await click(/Prévenir Mariama Diallo/);
    const req = http.expectOne(WALK_IN);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      hostUserId: 'u1',
      visitorName: 'Alpha Bah',
      visitorPhone: '+224 622-00-00-02',
      purpose: 'Réunion',
    });
    req.flush({ visitorName: 'Alpha Bah', hostName: 'Mariama Diallo', status: 'ARRIVED' });
    await flush();
    expect(el.textContent).toContain('Merci, Alpha Bah');
    expect(el.textContent).toContain('Nous avons prévenu Mariama Diallo de votre visite');
    expect(el.textContent).toContain('l’accueil vous donnera sa réponse');
    expect(voice.speak).toHaveBeenLastCalledWith(walkInSentPhrase('Mariama Diallo'));
    await click(/Terminé/);
    expect(button(/Je viens voir quelqu’un/)).toBeTruthy();
  });

  it('nom : prénom et nom exigés, avec le message des règles de saisie', async () => {
    await open();
    await click('Mariama Diallo');
    expect(button(/Continuer/).disabled).toBe(true);
    await typeOnScreen('ALPHA');
    await click(/Continuer/);
    expect(h1()).toBe('Votre prénom et votre nom');
    expect(el.querySelector('[role=alert]')?.textContent).toContain('Indiquez le prénom et le nom, de 2 lettres au moins chacun');
    await typeOnScreen(' DIALLO');
    expect(el.querySelector('[role=alert]')).toBeNull();
    expect(field()).toBe('Alpha Diallo');
  });

  it('téléphone : 9 chiffres exigés ; un numéro qui n’est pas guinéen est refusé', async () => {
    await open();
    await click('Mariama Diallo');
    await typeOnScreen('ALPHA BAH');
    await click(/Continuer/);
    await typeOnScreen('52200000');
    expect(button(/Continuer/).disabled).toBe(true);
    await typeOnScreen('2');
    expect(field()).toBe('+224 522-00-00-02');
    await click(/Continuer/);
    expect(h1()).toBe('Votre numéro de téléphone');
    expect(el.querySelector('[role=alert]')?.textContent).toContain(GUINEA_PHONE_ERROR);
  });

  it('motif tapé au clavier de l’écran (première lettre en capitale)', async () => {
    await open();
    await click('Mariama Diallo');
    await typeOnScreen('ALPHA BAH');
    await click(/Continuer/);
    await typeOnScreen('622000002');
    await click(/Continuer/);
    expect(button(/Continuer/).disabled).toBe(true);
    await typeOnScreen('DEPOT DE DOSSIER');
    expect(field()).toBe('Depot de dossier');
    await click(/Continuer/);
    expect(el.querySelector('[data-testid=summary]')?.textContent).toContain('Depot de dossier');
  });

  it('« Modifier » sur le récapitulatif ramène à l’étape ; les autres réponses sont gardées', async () => {
    await fillAll();
    await click('Modifier le téléphone');
    expect(h1()).toBe('Votre numéro de téléphone');
    await click('Effacer');
    await typeOnScreen('3');
    await click(/Continuer/);
    expect(h1()).toBe('Vérifiez avant de prévenir');
    expect(el.querySelector('[data-testid=summary]')?.textContent).toContain('+224 622-00-00-03');
    expect(el.querySelector('[data-testid=summary]')?.textContent).toContain('Réunion');
  });

  it('refus du serveur : message clair, le visiteur reste sur le récapitulatif', async () => {
    await fillAll();
    await click(/Prévenir Mariama Diallo/);
    http
      .expectOne(WALK_IN)
      .flush({ message: 'Personne introuvable dans cette agence.' }, { status: 404, statusText: 'Not Found' });
    await flush();
    expect(el.querySelector('[role=alert]')?.textContent).toContain('Personne introuvable dans cette agence.');
    expect(h1()).toBe('Vérifiez avant de prévenir');
    expect(button(/Prévenir Mariama Diallo/).disabled).toBe(false);
  });

  it('« Retour » revient à l’étape précédente, puis à l’accueil', async () => {
    await open();
    await click('Mariama Diallo');
    await typeOnScreen('ALPHA BAH');
    await click(/Continuer/);
    await click(/Retour/);
    expect(h1()).toBe('Votre prénom et votre nom');
    expect(field()).toBe('Alpha Bah');
    await click(/Retour/);
    expect(h1()).toBe('Qui venez-vous voir ?');
    await click(/Retour/);
    expect(button(/Je viens voir quelqu’un/)).toBeTruthy();
  });

  it('clavier physique : lettres, effacement et Entrée', async () => {
    await open();
    await click('Mariama Diallo');
    for (const key of [...'awa bahh', 'Backspace', 'Enter']) document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    await flush();
    expect(h1()).toBe('Votre numéro de téléphone');
    for (const key of [...'625453344']) document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    await flush();
    expect(field()).toBe('+224 625-45-33-44');
  });

  it('aucune personne à prévenir, ou serveur injoignable : on renvoie vers l’accueil', async () => {
    await open([]);
    expect(el.textContent).toContain('Adressez-vous à l’accueil');
    await click(/Retour/);
    await click(/Je viens voir quelqu’un/);
    http.expectOne(HOSTS).flush(null, { status: 0, statusText: 'Unknown Error' });
    await flush();
    expect(el.querySelector('[role=alert]')?.textContent).toContain('Adressez-vous à l’accueil');
  });

  it('30 s sans action : retour à l’accueil', async () => {
    await open();
    await click('Mariama Diallo');
    vi.advanceTimersByTime(IDLE_MS + 10);
    await flush();
    expect(button(/Je viens voir quelqu’un/)).toBeTruthy();
  });
});
