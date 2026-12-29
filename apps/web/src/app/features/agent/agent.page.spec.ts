import { Toaster, type ToastKind } from '../../core/toast';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { AgentPage } from './agent.page';
import { AuthStore } from '../../core/auth.store';
import { SOCKET_FACTORY } from '../../core/realtime';
import { Announcer } from '../../core/announcer';
import { FakeSocket, fakeSocketFactory } from '../../../testing/fake-socket';
import type { AgentDesk, Counter, ServiceAdmin, Ticket } from '../../core/models';
import { I18n } from '../../core/i18n';

const ME = 'u-agent';
const COUNTERS: Counter[] = [
  { id: 'c1', agencyId: 'a1', label: 'Guichet 1', status: 'CLOSED', currentAgentId: null, serviceIds: ['s-c', 's-k'] },
  { id: 'c2', agencyId: 'a1', label: 'Guichet 2', status: 'OPEN', currentAgentId: 'someone-else', serviceIds: ['s-c'] },
];
const svc = (id: string, prefix: string, fr: string): ServiceAdmin => ({
  id,
  agencyId: 'a1',
  prefix,
  name: { fr },
  icon: 'cash',
  color: '#1f6feb',
  avgServiceMinutes: 5,
  dailyQuota: null,
  active: true,
  sortOrder: 0,
});
const SERVICES: ServiceAdmin[] = [{ ...svc('s-c', 'C', 'Caisse'), name: { fr: 'Caisse', en: 'Cash desk' } }, svc('s-k', 'K', 'Crédit'), { ...svc('s-x', 'X', 'Fermé'), active: false }];
const ticket = (over: Partial<Ticket> = {}): Ticket => ({
  id: 't1',
  agencyId: 'a1',
  number: 'C-045',
  serviceId: 's-c',
  priority: 'NORMAL',
  status: 'OFFERED',
  language: 'fr',
  callCount: 0,
  counterId: 'c1',
  agentId: null,
  offeredToUserId: ME,
  offerExpiresAt: new Date(Date.now() + 30_000).toISOString(),
  createdAt: new Date().toISOString(),
  calledAt: null,
  servingAt: null,
  closedAt: null,
  ...over,
});

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();
const DESK: AgentDesk = {
  queue: [
    { serviceId: 's-c', prefix: 'C', color: '#1f6feb', waiting: 2, oldestAt: minutesAgo(14) },
    { serviceId: 's-k', prefix: 'K', color: '#8a6d00', waiting: 1, oldestAt: minutesAgo(6) },
  ],
  next: [
    { number: 'C-046', serviceId: 's-c', priority: 'NORMAL', createdAt: minutesAgo(14) },
    { number: 'K-012', serviceId: 's-k', priority: 'PREGNANT', createdAt: minutesAgo(6) },
  ],
  servedToday: 23,
  averageMinutes: 4,
};

describe('Poste agent (slides 3 et 6)', () => {
  let fixture: ComponentFixture<AgentPage>;
  let http: HttpTestingController;
  let el: HTMLElement;
  let sockets: FakeSocket[];
  const announcer = { announce: vi.fn(), alert: vi.fn() };

  const flush = async () => {
    for (let i = 0; i < 3; i++) {
      await Promise.resolve();
      await fixture.whenStable();
    }
    fixture.detectChanges();
  };
  const button = (label: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim().includes(label)) as HTMLButtonElement | undefined;
  const click = async (label: string) => {
    const b = button(label);
    if (!b) throw new Error(`Bouton « ${label} » introuvable : ${el.textContent}`);
    b.click();
    await flush();
  };

  const setup = async (counters = COUNTERS, current: Ticket | null = null, desk: AgentDesk = DESK) => {
    sockets = [];
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SOCKET_FACTORY, useValue: fakeSocketFactory(sockets) },
        { provide: Announcer, useValue: announcer },
      ],
    });
    TestBed.inject(AuthStore).setUser({
      id: ME,
      email: 'a@b.c',
      fullName: 'Aïssatou Bah',
      roles: ['AGENT'],
      organizationId: 'o1',
      agencyId: 'a1',
      active: true,
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(AgentPage);
    el = fixture.nativeElement;
    fixture.detectChanges();
    http.expectOne('/api/agencies/a1/counters').flush(counters);
    http.expectOne('/api/agencies/a1/reject-reasons').flush([{ id: 'r1', label: 'Dossier incomplet' }]);
    http.expectOne('/api/agencies/a1/services').flush(SERVICES);
    http.expectOne('/api/agent/current').flush(current);
    http.expectOne('/api/agent/desk').flush(desk);
    await flush();
  };
  /** Le panneau de la file est relu après chaque action réussie. */
  const flushDesk = () => http.match('/api/agent/desk').forEach((r) => r.flush(DESK));
  const key = async (k: string) => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    await flush();
  };

  const toasts = (kind?: ToastKind) =>
    TestBed.inject(Toaster)
      .items()
      .filter((t) => !kind || t.kind === kind)
      .map((t) => (t.text ? `${t.title} — ${t.text}` : t.title));

  const openCounter = async () => {
    await click('Ouvrir Guichet 1');
    http.expectOne('/api/counters/c1/open').flush({ ...COUNTERS[0], status: 'OPEN', currentAgentId: ME });
    await flush();
  };

  const offer = async (t = ticket()) => {
    sockets[0].serverEmit('ticket.offered', t);
    await flush();
  };

  afterEach(() => {
    flushDesk();
    http.verify();
  });

  it("sans guichet : propose d'ouvrir un guichet libre, pas celui d'un collègue", async () => {
    await setup();
    expect(button('Ouvrir Guichet 1')).toBeDefined();
    expect(button('Ouvrir Guichet 2')).toBeUndefined();
    await openCounter();
    expect(el.textContent).toContain('Guichet 1');
    expect(el.textContent).toContain('En attente du prochain client');
    expect(toasts('success')).toEqual(['Guichet 1 ouvert — Les clients de vos services vont vous être proposés.']);
  });

  it('action refusée par le serveur : notification d’erreur avec le numéro, puis état relu', async () => {
    await setup();
    await openCounter();
    await offer();
    await click('Accepter');
    http.expectOne('/api/tickets/t1/accept').flush({ message: 'Ce ticket a été proposé à un autre agent' }, { status: 409, statusText: 'Conflict' });
    await flush();
    expect(toasts('error')).toEqual(['C-045 : client non accepté — Ce ticket a été proposé à un autre agent']);
    http.expectOne('/api/agencies/a1/counters').flush([{ ...COUNTERS[0], status: 'OPEN', currentAgentId: ME }, COUNTERS[1]]);
    http.expectOne('/api/agent/current').flush(null);
    await flush();
    flushDesk();
    await flush();
    expect(el.textContent).not.toContain('Une personne vous attend');
  });

  it('guichet déjà ouvert par l’agent : repris tel quel', async () => {
    await setup([{ ...COUNTERS[0], status: 'OPEN', currentAgentId: ME }, COUNTERS[1]]);
    expect(button('Ouvrir Guichet 1')).toBeUndefined();
    expect(el.textContent).toContain('En attente du prochain client');
  });

  it('« Une personne vous attend » : numéro, service, alerte sonore ; accepter appelle le client', async () => {
    await setup();
    await openCounter();
    await offer();
    expect(el.textContent).toContain('Une personne vous attend');
    expect(el.textContent).toContain('C-045');
    expect(el.textContent).toContain('Caisse');
    expect(announcer.alert).toHaveBeenCalled();

    await click('Accepter');
    http.expectOne('/api/tickets/t1/accept').flush(ticket({ status: 'CALLED', callCount: 1, agentId: ME, offeredToUserId: null }));
    await flush();
    expect(button('Rappeler')).toBeDefined();
    expect(button('Le client est là')).toBeDefined();
    expect(el.textContent).toContain('Appel 1 sur 3');
  });

  it('rejeter : commentaire obligatoire, motif et retour en file', async () => {
    await setup();
    await openCounter();
    await offer();
    await click('Rejeter');
    const submit = button('Confirmer le rejet')!;
    expect(submit.disabled).toBe(true);

    const select = el.querySelector<HTMLSelectElement>('select[name=reason]')!;
    select.value = 'r1';
    select.dispatchEvent(new Event('change'));
    const comment = el.querySelector<HTMLTextAreaElement>('textarea[name=comment]')!;
    comment.value = 'Pièce manquante';
    comment.dispatchEvent(new Event('input'));
    await flush();
    expect(button('Confirmer le rejet')!.disabled).toBe(false);

    await click('Confirmer le rejet');
    const req = http.expectOne('/api/tickets/t1/reject');
    expect(req.request.body).toEqual({ comment: 'Pièce manquante', reasonId: 'r1', outcome: 'REQUEUE' });
    req.flush(ticket({ status: 'WAITING', offeredToUserId: null }));
    await flush();
    expect(el.textContent).toContain('En attente du prochain client');
    expect(toasts('success')).toContain('C-045 rejeté et remis en file — Il sera proposé à un autre agent.');
  });

  it('rejeter en transférant : le service de destination est envoyé', async () => {
    await setup();
    await openCounter();
    await offer();
    await click('Rejeter');
    el.querySelector<HTMLInputElement>('input[value=TRANSFER]')!.click();
    await flush();
    const target = el.querySelector<HTMLSelectElement>('select[name=target]')!;
    target.value = 's-k';
    target.dispatchEvent(new Event('change'));
    const comment = el.querySelector<HTMLTextAreaElement>('textarea[name=comment]')!;
    comment.value = 'Relève du crédit';
    comment.dispatchEvent(new Event('input'));
    await flush();
    await click('Confirmer le rejet');
    expect(http.expectOne('/api/tickets/t1/reject').request.body).toEqual({
      comment: 'Relève du crédit',
      outcome: 'TRANSFER',
      targetServiceId: 's-k',
    });
  });

  it('rappels : 3 au maximum, puis « Absent »', async () => {
    await setup([{ ...COUNTERS[0], status: 'OPEN', currentAgentId: ME }], ticket({ status: 'CALLED', callCount: 3, agentId: ME, offeredToUserId: null }));
    expect(el.textContent).toContain('Appel 3 sur 3');
    expect(button('Rappeler')!.disabled).toBe(true);
    await click('Absent');
    http.expectOne('/api/tickets/t1/no-show').flush(ticket({ status: 'NO_SHOW' }));
    await flush();
    expect(el.textContent).toContain('En attente du prochain client');
    expect(toasts('info')).toEqual(['C-045 marqué absent — Le client suivant vous sera proposé dès qu’il y en a un.']);
  });

  it('mettre en attente après 3 appels (slide 3) : motif facultatif, le poste se libère', async () => {
    await setup([{ ...COUNTERS[0], status: 'OPEN', currentAgentId: ME }], ticket({ status: 'CALLED', callCount: 3, agentId: ME, offeredToUserId: null }));
    await click('Mettre en attente');
    const comment = el.querySelector<HTMLTextAreaElement>('textarea[name=holdComment]')!;
    comment.value = 'Client parti chercher sa pièce';
    comment.dispatchEvent(new Event('input'));
    await flush();
    await click('Confirmer la mise en attente');
    const req = http.expectOne('/api/tickets/t1/hold');
    expect(req.request.body).toEqual({ comment: 'Client parti chercher sa pièce' });
    req.flush(ticket({ status: 'ON_HOLD', callCount: 3, agentId: ME, offeredToUserId: null }));
    await flush();
    expect(el.textContent).toContain('En attente du prochain client');
    expect(toasts('success')).toEqual(['C-045 mis en attente — Le client garde sa place ; l’accueil ou le chef d’agence le remettra en file.']);
  });

  it('service en cours : terminer libère le poste ; pause et fermeture bloquées pendant le service', async () => {
    await setup(
      [{ ...COUNTERS[0], status: 'OPEN', currentAgentId: ME }],
      ticket({ status: 'SERVING', callCount: 1, agentId: ME, offeredToUserId: null }),
    );
    expect(button('Pause')!.disabled).toBe(true);
    expect(button('Fermer le guichet')!.disabled).toBe(true);
    await click('Terminer');
    http.expectOne('/api/tickets/t1/close').flush(ticket({ status: 'DONE' }));
    await flush();
    expect(button('Pause')!.disabled).toBe(false);
    expect(toasts('success')).toEqual(['C-045 terminé — Le client suivant vous sera proposé dès qu’il y en a un.']);
  });

  it('client suivant proposé avant la réponse de « Terminer » : la proposition reste affichée', async () => {
    await setup(
      [{ ...COUNTERS[0], status: 'OPEN', currentAgentId: ME }],
      ticket({ status: 'SERVING', callCount: 1, agentId: ME, offeredToUserId: null }),
    );
    await click('Terminer');
    const close = http.expectOne('/api/tickets/t1/close');
    // Le serveur propose déjà le suivant (temps réel) avant que la réponse HTTP n'arrive
    await offer(ticket({ id: 't2', number: 'C-046', priority: 'ELDERLY' }));
    close.flush(ticket({ status: 'DONE' }));
    await flush();
    expect(el.textContent).toContain('C-046');
    expect(button('Accepter')).toBeTruthy();
    expect(toasts('success')).toEqual(['C-045 terminé — Le client suivant vous sera proposé dès qu’il y en a un.']);
  });

  it('client suivant proposé avant la réponse de « Transférer » : la proposition reste affichée', async () => {
    await setup(
      [{ ...COUNTERS[0], status: 'OPEN', currentAgentId: ME }],
      ticket({ status: 'SERVING', callCount: 1, agentId: ME, offeredToUserId: null }),
    );
    await click('Transférer');
    const select = el.querySelector<HTMLSelectElement>('select')!;
    select.value = select.options[1]!.value;
    select.dispatchEvent(new Event('change'));
    await flush();
    await click('Confirmer le transfert');
    const req = http.expectOne((r) => r.url === '/api/tickets/t1/transfer');
    await offer(ticket({ id: 't2', number: 'C-046' }));
    req.flush(ticket({ status: 'WAITING', agentId: null, offeredToUserId: null }));
    await flush();
    expect(el.textContent).toContain('C-046');
    expect(button('Accepter')).toBeTruthy();
  });

  it('proposition reprise par le serveur (30 s sans réponse) : la carte disparaît', async () => {
    await setup([{ ...COUNTERS[0], status: 'OPEN', currentAgentId: ME }]);
    await offer();
    sockets[0].serverEmit('ticket.updated', ticket({ status: 'WAITING', offeredToUserId: null }));
    await flush();
    expect(el.textContent).not.toContain('Une personne vous attend');
  });

  it('connexion temps réel perdue puis rétablie : indicateur, notification, état relu', async () => {
    await setup([{ ...COUNTERS[0], status: 'OPEN', currentAgentId: ME }]);
    sockets[0].serverEmit('connect');
    await flush();
    expect(toasts()).toEqual([]); // première connexion : rien à signaler
    sockets[0].serverEmit('disconnect');
    await flush();
    expect(el.textContent).toContain('Hors ligne');
    sockets[0].serverEmit('connect');
    await flush();
    expect(toasts('success')).toEqual(['Connexion rétablie — Votre poste est de nouveau à jour.']);
    http.expectOne('/api/agencies/a1/counters').flush([{ ...COUNTERS[0], status: 'OPEN', currentAgentId: ME }]);
    http.expectOne('/api/agent/current').flush(null);
    await flush();
    flushDesk();
    await flush();
    expect(el.textContent).not.toContain('Hors ligne');
  });

  it('panneau de la file : personnes par service, plus longue attente, prochains dans l’ordre, journée', async () => {
    await setup([{ ...COUNTERS[0], status: 'OPEN', currentAgentId: ME }]);
    const queue = el.querySelector('[data-testid=my-queue]')!.textContent!;
    expect(queue).toContain('Ma file');
    expect(queue).toContain('3 personnes');
    expect(queue).toContain('Plus longue attente 14 min');
    expect(el.querySelector('[data-testid=my-queue] .n.late')!.textContent!.trim()).toBe('2');
    const next = el.querySelector('[data-testid=next]')!.textContent!;
    expect(next.indexOf('C-046')).toBeLessThan(next.indexOf('K-012'));
    expect(next).toContain('Femme enceinte');
    const day = el.querySelector('[data-testid=day]')!.textContent!;
    expect(day).toContain('23');
    expect(day).toContain('4 min');
  });

  it('client au guichet : chrono, faits, parcours du ticket et prochain pour l’agent', async () => {
    const calledAt = minutesAgo(3);
    await setup(
      [{ ...COUNTERS[0], status: 'OPEN', currentAgentId: ME }],
      ticket({ status: 'SERVING', callCount: 1, agentId: ME, offeredToUserId: null, priority: 'ELDERLY', createdAt: minutesAgo(15), calledAt, servingAt: calledAt }),
    );
    expect(el.textContent).toContain('Au guichet depuis');
    expect(el.textContent).toContain('Personne âgée, passe en priorité');
    expect(el.querySelector('.facts')!.textContent).toContain('12 min');
    expect(el.querySelector('.facts')!.textContent).toContain('1 fois');
    expect(el.querySelector('.facts')!.textContent).toContain('C-046');
    const steps = [...el.querySelectorAll('.rail .st')];
    expect(steps.map((s) => s.className.includes('done'))).toEqual([true, true, false, false]);
    expect(steps[2]!.getAttribute('aria-current')).toBe('step');
  });

  it('raccourcis clavier : Entrée accepte, R rappelle, A marque absent ; rien pendant un formulaire', async () => {
    await setup();
    await openCounter();
    flushDesk();
    await offer();
    await key('Enter');
    http.expectOne('/api/tickets/t1/accept').flush(ticket({ status: 'CALLED', callCount: 1, agentId: ME, offeredToUserId: null, calledAt: new Date().toISOString() }));
    await flush();
    flushDesk();
    await key('r');
    http.expectOne('/api/tickets/t1/recall').flush(ticket({ status: 'CALLED', callCount: 2, agentId: ME, offeredToUserId: null }));
    await flush();
    flushDesk();
    await click('Mettre en attente');
    await key('a');
    http.expectNone('/api/tickets/t1/no-show');
    await click('Retour');
    await key('a');
    http.expectOne('/api/tickets/t1/no-show').flush(ticket({ status: 'NO_SHOW' }));
    await flush();
  });

  it('interface en anglais : textes, nom anglais du service, notifications', async () => {
    await setup();
    TestBed.inject(I18n).use('en');
    await flush();
    expect(el.textContent).toContain('Choose your counter');
    await click('Open Guichet 1');
    http.expectOne('/api/counters/c1/open').flush({ ...COUNTERS[0], status: 'OPEN', currentAgentId: ME });
    await flush();
    expect(toasts('success')).toEqual(['Guichet 1 open — Customers for your services will now be offered to you.']);
    expect(el.textContent).toContain('Waiting for the next customer');
    expect(el.textContent).toContain('My queue');
    expect(el.textContent).toContain('Longest wait 14 min');
    await offer(ticket({ language: 'en' }));
    expect(el.textContent).toContain('Someone is waiting for you');
    expect(el.textContent).toContain('Cash desk');
    expect(el.textContent).toContain('in English');
    expect(button('Accept')).toBeDefined();
    expect(button('Reject')).toBeDefined();
  });
});
