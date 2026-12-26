import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { AgentPage } from './agent.page';
import { AuthStore } from '../../core/auth.store';
import { SOCKET_FACTORY } from '../../core/realtime';
import { Announcer } from '../../core/announcer';
import { FakeSocket, fakeSocketFactory } from '../../../testing/fake-socket';
import type { Counter, ServiceAdmin, Ticket } from '../../core/models';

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
const SERVICES: ServiceAdmin[] = [svc('s-c', 'C', 'Caisse'), svc('s-k', 'K', 'Crédit'), { ...svc('s-x', 'X', 'Fermé'), active: false }];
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

  const setup = async (counters = COUNTERS, current: Ticket | null = null) => {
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
    TestBed.inject(AuthStore).setSession('jwt', {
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
    await flush();
  };

  const openCounter = async () => {
    await click('Ouvrir Guichet 1');
    http.expectOne('/api/counters/c1/open').flush({ ...COUNTERS[0], status: 'OPEN', currentAgentId: ME });
    await flush();
  };

  const offer = async (t = ticket()) => {
    sockets[0].serverEmit('ticket.offered', t);
    await flush();
  };

  afterEach(() => http.verify());

  it("sans guichet : propose d'ouvrir un guichet libre, pas celui d'un collègue", async () => {
    await setup();
    expect(button('Ouvrir Guichet 1')).toBeDefined();
    expect(button('Ouvrir Guichet 2')).toBeUndefined();
    await openCounter();
    expect(el.textContent).toContain('Guichet 1');
    expect(el.textContent).toContain('En attente du prochain client');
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
  });

  it('proposition reprise par le serveur (30 s sans réponse) : la carte disparaît', async () => {
    await setup([{ ...COUNTERS[0], status: 'OPEN', currentAgentId: ME }]);
    await offer();
    sockets[0].serverEmit('ticket.updated', ticket({ status: 'WAITING', offeredToUserId: null }));
    await flush();
    expect(el.textContent).not.toContain('Une personne vous attend');
  });
});
