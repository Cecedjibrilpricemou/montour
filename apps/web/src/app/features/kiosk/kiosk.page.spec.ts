import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { KioskPage, REFRESH_MS } from './kiosk.page';
import { TicketPrinter } from '../../core/ticket-printer';
import type { KioskConfig, KioskService, TicketReceipt } from '../../core/models';
import { KioskVoice, priorityPhrase, servicesPhrase, ticketPhrase } from '../../core/kiosk-voice';

const CONFIG: KioskConfig = {
  agencyId: 'a1',
  agencyName: 'Agence de Kaloum',
  services: [
    { id: 's-c', prefix: 'C', name: { fr: 'Caisse' }, icon: 'cash', color: '#1f6feb', waiting: 5, estimatedWaitMinutes: 12 },
    { id: 's-k', prefix: 'K', name: { fr: 'Crédit', en: 'Loans' }, icon: 'credit', color: '#bf8700', waiting: 0, estimatedWaitMinutes: 0 },
  ],
  priorities: ['NORMAL', 'VIP', 'ELDERLY', 'PREGNANT', 'APPOINTMENT'],
  languages: ['fr', 'en'],
};

const RECEIPT: TicketReceipt = {
  id: 't1',
  number: 'C-045',
  serviceId: 's-c',
  serviceName: 'Caisse',
  priority: 'NORMAL',
  peopleAhead: 3,
  estimatedWaitMinutes: 12,
  createdAt: '2026-12-26T10:00:00Z',
};

describe('Borne (slides 3, 6 et 12)', () => {
  let fixture: ComponentFixture<KioskPage>;
  let http: HttpTestingController;
  let el: HTMLElement;
  const printer = { print: vi.fn().mockResolvedValue(undefined) };
  const voice = { speak: vi.fn(), stop: vi.fn(), use: vi.fn() };

  const flush = async () => {
    await Promise.resolve();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const click = async (label: string | RegExp) => {
    const btn = [...el.querySelectorAll('button')].find((b) =>
      typeof label === 'string' ? b.textContent?.includes(label) : label.test(b.textContent ?? ''),
    );
    if (!btn) throw new Error(`Bouton « ${label} » introuvable dans : ${el.textContent}`);
    btn.click();
    await flush();
  };

  beforeEach(async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    printer.print.mockClear();
    voice.speak.mockClear();
    voice.stop.mockClear();
    voice.use.mockClear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: TicketPrinter, useValue: printer }, { provide: KioskVoice, useValue: voice }],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(KioskPage);
    fixture.componentRef.setInput('agencyId', 'a1');
    el = fixture.nativeElement;
    fixture.detectChanges();
    http.expectOne('/api/agencies/a1/kiosk').flush(CONFIG);
    http.expectOne('/api/agencies/a1/brand').flush({ color: '#c8102e', accent: '#ffffff' });
    await flush();
  });

  afterEach(() => {
    http.verify();
    vi.useRealTimers();
  });

  it('aux couleurs du client de l’agence ; rendues à la plateforme en quittant la borne', () => {
    const root = document.documentElement;
    expect(root.style.getPropertyValue('--brand')).toBe('#c8102e');
    expect(root.style.getPropertyValue('--signal')).toBe('#ffffff');
    fixture.destroy();
    expect(root.style.getPropertyValue('--brand')).toBe('');
  });

  it("accueil en français et en anglais : nom de l'agence, les deux langues, chacune dans sa langue", () => {
    expect(el.textContent).toContain('Agence de Kaloum');
    expect(el.querySelector('h1')!.textContent).toContain('Bienvenue');
    expect(el.querySelector('h1')!.textContent).toContain('Welcome');
    const languages = [...el.querySelectorAll<HTMLButtonElement>('.language')];
    expect(languages.map((b) => b.getAttribute('lang'))).toEqual(['fr', 'en']);
    expect(languages[1].textContent).toContain('English');
    expect(languages[1].textContent).toContain('Continue in English');
    expect(el.textContent).toContain('I have an appointment');
    expect(el.textContent).toContain('I’m here to see someone');
  });

  it('un ancien serveur d’agence propose encore les langues locales : seules français et anglais s’affichent', async () => {
    fixture.componentInstance['config'].set({ ...CONFIG, languages: ['fr', 'sus', 'en', 'fuf'] });
    await flush();
    expect([...el.querySelectorAll('.language')].map((b) => b.getAttribute('lang'))).toEqual(['fr', 'en']);
    expect(el.textContent).not.toContain('Sosoxui');
  });

  it('parcours complet : langue → service → priorité → ticket imprimé', async () => {
    await click('Français');
    await click('Caisse');
    // priorités que le visiteur peut choisir seul (pas VIP ni rendez-vous)
    expect(el.textContent).toContain('Personne âgée');
    expect(el.textContent).toContain('Femme enceinte');
    expect(el.textContent).not.toContain('Client prioritaire');

    await click('Non, prendre mon ticket');
    const req = http.expectOne('/api/agencies/a1/tickets');
    expect(req.request.body).toEqual({ serviceId: 's-c', priority: 'NORMAL', language: 'fr' });
    req.flush(RECEIPT);
    await flush();

    expect(el.textContent).toContain('C-045');
    expect(el.textContent).toContain('3 personnes devant vous');
    expect(el.textContent).toContain('12 min');
    expect(printer.print).toHaveBeenCalledWith(RECEIPT, 'Agence de Kaloum', 'fr');
  });

  it('en anglais : services, situations, ticket et impression en anglais ; retour au français à l’accueil', async () => {
    await click('English');
    expect(el.querySelector('main')!.getAttribute('lang')).toBe('en');
    expect(el.querySelector('h1.question')!.textContent!.trim()).toBe('Choose your service');
    // nom anglais s'il existe, sinon français
    expect(el.textContent).toContain('Loans');
    expect(el.textContent).toContain('Caisse');
    expect(el.textContent).toContain('Your ticket prints in English.');

    await click('Caisse');
    expect(el.textContent).toContain('Does one of these apply to you?');
    expect(el.textContent).toContain('Older person');
    expect(el.textContent).toContain('Pregnant woman');

    await click('No, take my ticket');
    const req = http.expectOne('/api/agencies/a1/tickets');
    expect(req.request.body).toEqual({ serviceId: 's-c', priority: 'NORMAL', language: 'en' });
    const english = { ...RECEIPT, serviceName: 'Cash desk' };
    req.flush(english);
    await flush();
    expect(el.textContent).toContain('Cash desk');
    expect(el.textContent).toContain('3 people ahead');
    expect(el.textContent).toContain('Estimated wait: 12 min');
    expect(el.textContent).toContain('Take your ticket.');
    expect(printer.print).toHaveBeenCalledWith(english, 'Agence de Kaloum', 'en');

    await click('Done');
    expect(el.querySelector('main')!.getAttribute('lang')).toBe('fr');
    expect(voice.use).toHaveBeenLastCalledWith('fr');
  });

  it('tuiles : lettre du ticket et attente de chaque service, dans la langue choisie', async () => {
    await click('Français');
    const [caisse, credit] = [...el.querySelectorAll<HTMLElement>('.tiles .tile')];
    expect(caisse.querySelector('.letter')!.textContent).toBe('C');
    expect(caisse.textContent).toContain('Environ 12 min');
    expect(caisse.textContent).toContain('5 personnes devant vous');
    expect(credit.textContent).toContain('Pas d’attente');
    await click('Retour');
    await click('English');
    const tiles = [...el.querySelectorAll<HTMLElement>('.tiles .tile')];
    expect(tiles[0].textContent).toContain('About 12 min');
    expect(tiles[0].textContent).toContain('5 people ahead');
    expect(tiles[1].textContent).toContain('No wait');
  });

  it('étapes Langue, Service, Ticket : l’étape en cours est signalée', async () => {
    const current = () => el.querySelector('.stop[aria-current="step"]')!.textContent!.trim();
    expect(current()).toBe('Langue / Language');
    await click('English');
    expect(current()).toBe('Service');
    await click('Caisse');
    expect(current()).toBe('Service');
    await click('No, take my ticket');
    http.expectOne('/api/agencies/a1/tickets').flush(RECEIPT);
    await flush();
    expect(current()).toBe('Ticket');
  });

  it('l’attente des tuiles est rafraîchie chaque minute', async () => {
    await vi.advanceTimersByTimeAsync(REFRESH_MS);
    http.expectOne('/api/agencies/a1/kiosk').flush({ ...CONFIG, services: [{ ...CONFIG.services[0], waiting: 9, estimatedWaitMinutes: 20 }] });
    await flush();
    await click('Français');
    expect(el.textContent).toContain('9 personnes devant vous');
  });

  it('erreur du serveur en anglais : consigne générale en anglais (les messages du serveur sont en français)', async () => {
    await click('English');
    await click('Caisse');
    await click('No, take my ticket');
    http
      .expectOne('/api/agencies/a1/tickets')
      .flush({ message: 'Quota quotidien atteint pour ce service (2 tickets)' }, { status: 409, statusText: 'Conflict' });
    await flush();
    expect(el.textContent).toContain('The ticket could not be taken');
    expect(el.textContent).toContain('Please ask at the reception desk');
    expect(el.textContent).not.toContain('Quota quotidien');
  });

  it('écran des situations : « Non, prendre mon ticket » en premier, en grand ; les situations ensuite', async () => {
    await click('Français');
    await click('Caisse');
    const buttons = [...el.querySelectorAll<HTMLButtonElement>('.priorities button')];
    expect(buttons[0]!.textContent).toContain('Non, prendre mon ticket');
    expect(buttons[0]!.textContent).toContain('Aucune de ces situations');
    expect(el.querySelector('.priorities')!.textContent).toContain('Oui, je suis');
    expect(el.textContent).not.toContain('Aucune priorité');
    http.expectNone('/api/agencies/a1/tickets');
  });

  it("imprimante en panne : le numéro reste affiché et le visiteur est invité à le noter", async () => {
    printer.print.mockRejectedValueOnce(new Error('Imprimante injoignable'));
    await click('Français');
    await click('Caisse');
    await click('Non, prendre mon ticket');
    http.expectOne('/api/agencies/a1/tickets').flush(RECEIPT);
    await flush();
    expect(el.textContent).toContain('C-045');
    expect(el.textContent).toContain('Le ticket n’a pas pu être imprimé');
    expect(el.textContent).not.toContain('Prenez votre ticket');
  });

  it('ticket affiché : retour à l’accueil après 30 s (slide 12)', async () => {
    await click('Français');
    await click('Caisse');
    await click('Personne âgée');
    http.expectOne('/api/agencies/a1/tickets').flush({ ...RECEIPT, priority: 'ELDERLY' });
    await flush();
    expect(el.textContent).toContain('C-045');

    await vi.advanceTimersByTimeAsync(30_000);
    await flush();
    expect(el.textContent).not.toContain('C-045');
    expect(el.textContent).toContain('Bienvenue');
  });

  it('sans action pendant 30 s, la borne revient à l’accueil', async () => {
    await click('Français');
    expect(el.textContent).toContain('Caisse');
    await vi.advanceTimersByTimeAsync(29_000);
    await flush();
    expect(el.textContent).toContain('Caisse');
    await vi.advanceTimersByTimeAsync(2_000);
    await flush();
    expect(el.textContent).toContain('Bienvenue');
    expect(el.textContent).not.toContain('Caisse');
  });

  it('retour : revenir au choix précédent', async () => {
    await click('Français');
    await click('Caisse');
    await click('Retour');
    expect(el.textContent).toContain('Crédit');
  });

  it('erreur du serveur : message clair et possibilité de réessayer', async () => {
    await click('Français');
    await click('Caisse');
    await click('Non, prendre mon ticket');
    http
      .expectOne('/api/agencies/a1/tickets')
      .flush({ message: 'Quota quotidien atteint pour ce service (2 tickets)' }, { status: 409, statusText: 'Conflict' });
    await flush();
    expect(el.textContent).toContain('Quota quotidien atteint');
    expect(printer.print).not.toHaveBeenCalled();
    await click('Réessayer');
    http.expectOne('/api/agencies/a1/tickets').flush(RECEIPT);
    await flush();
    expect(el.textContent).toContain('C-045');
  });

  it('secteur sans priorité au choix du visiteur : le ticket est pris dès le choix du service', async () => {
    fixture.componentInstance['config'].set({ ...CONFIG, priorities: ['NORMAL', 'VIP'] });
    await click('Français');
    await click('Caisse');
    http.expectOne('/api/agencies/a1/tickets').flush(RECEIPT);
    await flush();
    expect(el.textContent).toContain('C-045');
  });

  describe('beaucoup de services (hôpital)', () => {
    const NAMES = ['Urgences', 'Consultation', 'Laboratoire', 'Pharmacie', 'Caisse', 'Radiologie', 'Maternité',
      'Pédiatrie', 'Dentiste', 'Ophtalmologie', 'Cardiologie', 'Vaccination', 'Kinésithérapie', 'Résultats d’analyses'];
    const services: KioskService[] = NAMES.map((n, i) => ({
      id: `s${i}`, prefix: String.fromCharCode(65 + i), name: { fr: n }, icon: 'info', color: '#1f6feb',
    }));
    const tiles = () => [...el.querySelectorAll<HTMLElement>('.tiles .tile')].map((t) => t.querySelector('.tile-name')!.textContent!.trim());

    beforeEach(async () => {
      fixture.componentInstance['config'].set({ ...CONFIG, services });
      await flush();
    });

    it('14 services : deux pages de 7 qui tiennent à l’écran, « Autres services » et retour', async () => {
      await click('Français');
      expect(tiles()).toEqual(NAMES.slice(0, 7));
      expect(el.querySelector('.tiles')!.getAttribute('data-density')).toBe('medium');
      expect(el.querySelector('.pager')!.textContent).toContain('Page 1 sur 2');
      expect([...el.querySelectorAll<HTMLButtonElement>('.pager button')].find((b) => b.textContent!.includes('Services précédents'))!.disabled).toBe(true);

      await click('Autres services');
      expect(tiles()).toEqual(NAMES.slice(7));
      expect(el.querySelector('.pager')!.textContent).toContain('Page 2 sur 2');
      expect(voice.speak).toHaveBeenLastCalledWith(servicesPhrase(NAMES.slice(7), true));

      await click('Services précédents');
      expect(tiles()).toEqual(NAMES.slice(0, 7));
    });

    it('le service choisi sur la page 2 est bien celui transmis ; la borne revient ensuite à la page 1', async () => {
      await click('Français');
      await click('Autres services');
      await click('Résultats d’analyses');
      await click('Non, prendre mon ticket');
      const req = http.expectOne('/api/agencies/a1/tickets');
      expect(req.request.body.serviceId).toBe('s13');
      req.flush(RECEIPT);
      await flush();
      await click('Terminé');
      await click('Français');
      expect(tiles()).toEqual(NAMES.slice(0, 7));
    });

    it('la question convient à toute liste de services (banque, hôpital)', async () => {
      await click('Français');
      expect(el.querySelector('h1.question')!.textContent!.trim()).toBe('Choisissez votre service');
    });

    it('4 services ou moins : pas de pages', async () => {
      fixture.componentInstance['config'].set(CONFIG);
      await flush();
      await click('Français');
      expect(el.querySelector('.pager')).toBeNull();
      expect(el.querySelector('.tiles')!.getAttribute('data-density')).toBe('large');
    });
  });

  describe('voix (slide 6 : pictogrammes avec audio)', () => {
    it('lit les services, les situations, puis le numéro ; « Réécouter » répète', async () => {
      await click('Français');
      expect(voice.speak).toHaveBeenLastCalledWith(servicesPhrase(['Caisse', 'Crédit'], false));
      voice.speak.mockClear();
      await click('Réécouter');
      expect(voice.speak).toHaveBeenCalledWith(servicesPhrase(['Caisse', 'Crédit'], false));

      await click('Caisse');
      expect(voice.speak).toHaveBeenLastCalledWith(priorityPhrase(['Personne âgée', 'Femme enceinte']));

      await click('Non, prendre mon ticket');
      http.expectOne('/api/agencies/a1/tickets').flush(RECEIPT);
      await flush();
      expect(voice.speak).toHaveBeenLastCalledWith(ticketPhrase(RECEIPT, true));

      await click('Terminé');
      expect(voice.stop).toHaveBeenCalled();
    });

    it('ticket non imprimé : la voix invite à retenir le numéro', async () => {
      printer.print.mockRejectedValueOnce(new Error('Imprimante injoignable'));
      await click('Français');
      await click('Caisse');
      await click('Non, prendre mon ticket');
      http.expectOne('/api/agencies/a1/tickets').flush(RECEIPT);
      await flush();
      expect(voice.speak).toHaveBeenLastCalledWith(ticketPhrase(RECEIPT, false));
    });

    it('anglais : la voix passe en anglais et lit les consignes en anglais', async () => {
      await click('English');
      expect(voice.use).toHaveBeenLastCalledWith('en');
      expect(voice.speak).toHaveBeenLastCalledWith(servicesPhrase(['Caisse', 'Loans'], false, 'en'));
      await click('Listen again');
      expect(voice.speak).toHaveBeenLastCalledWith(servicesPhrase(['Caisse', 'Loans'], false, 'en'));
      await click('Caisse');
      expect(voice.speak).toHaveBeenLastCalledWith(priorityPhrase(['Older person', 'Pregnant woman'], 'en'));
      await click('No, take my ticket');
      http.expectOne('/api/agencies/a1/tickets').flush(RECEIPT);
      await flush();
      expect(voice.speak).toHaveBeenLastCalledWith(ticketPhrase(RECEIPT, true, 'en'));
    });
  });
});
