import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { KioskPage } from './kiosk.page';
import { TicketPrinter } from '../../core/ticket-printer';
import type { KioskConfig, KioskService, TicketReceipt } from '../../core/models';
import { KioskVoice, priorityPhrase, servicesPhrase, ticketPhrase } from '../../core/kiosk-voice';

const CONFIG: KioskConfig = {
  agencyId: 'a1',
  agencyName: 'Agence de Kaloum',
  services: [
    { id: 's-c', prefix: 'C', name: { fr: 'Caisse' }, icon: 'cash', color: '#1f6feb' },
    { id: 's-k', prefix: 'K', name: { fr: 'Crédit', sus: 'Doni' }, icon: 'credit', color: '#bf8700' },
  ],
  priorities: ['NORMAL', 'VIP', 'ELDERLY', 'PREGNANT', 'APPOINTMENT'],
  languages: ['fr', 'sus', 'emk', 'fuf'],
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
  const voice = { speak: vi.fn(), stop: vi.fn() };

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

  it("accueil : nom de l'agence et les 4 langues, chacune dans sa langue", () => {
    expect(el.textContent).toContain('Agence de Kaloum');
    for (const name of ['Français', 'Sosoxui', 'Maninkakan', 'Pular']) expect(el.textContent).toContain(name);
  });

  it('parcours complet : langue → service → priorité → ticket imprimé', async () => {
    await click('Sosoxui');
    // libellé local s'il existe, sinon français
    expect(el.textContent).toContain('Caisse');
    expect(el.textContent).toContain('Doni');

    await click('Caisse');
    // priorités que le visiteur peut choisir seul (pas VIP ni rendez-vous)
    expect(el.textContent).toContain('Personne âgée');
    expect(el.textContent).toContain('Femme enceinte');
    expect(el.textContent).not.toContain('Client prioritaire');

    await click('Non, prendre mon ticket');
    const req = http.expectOne('/api/agencies/a1/tickets');
    expect(req.request.body).toEqual({ serviceId: 's-c', priority: 'NORMAL', language: 'sus' });
    req.flush(RECEIPT);
    await flush();

    expect(el.textContent).toContain('C-045');
    expect(el.textContent).toContain('3 personnes devant vous');
    expect(el.textContent).toContain('12 min');
    expect(printer.print).toHaveBeenCalledWith(RECEIPT, 'Agence de Kaloum');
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
    expect(el.textContent).toContain('Sosoxui');
  });

  it('sans action pendant 30 s, la borne revient à l’accueil', async () => {
    await click('Français');
    expect(el.textContent).toContain('Caisse');
    await vi.advanceTimersByTimeAsync(29_000);
    await flush();
    expect(el.textContent).toContain('Caisse');
    await vi.advanceTimersByTimeAsync(2_000);
    await flush();
    expect(el.textContent).toContain('Maninkakan');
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

  describe('voix en français (slide 6 : pictogrammes avec audio)', () => {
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

    it('autre langue : pas de voix française (voix natives à venir), pas de bouton « Réécouter »', async () => {
      await click('Sosoxui');
      expect(voice.speak).not.toHaveBeenCalled();
      expect([...el.querySelectorAll('button')].some((b) => b.textContent!.includes('Réécouter'))).toBe(false);
    });
  });
});
