import { I18n } from '../../core/i18n';
import { Toaster, type ToastKind } from '../../core/toast';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import type { Role } from '@qms/shared';
import { SupervisionPage } from './supervision.page';
import { AuthStore } from '../../core/auth.store';
import { SOCKET_FACTORY } from '../../core/realtime';
import { FakeSocket, fakeSocketFactory } from '../../../testing/fake-socket';
import type { Agency, Dashboard, Device, SyncStatus, Ticket } from '../../core/models';

const agency = (id: string, name: string): Agency => ({
  id,
  organizationId: 'o1',
  organizationName: 'Banque de démonstration',
  sector: 'BANK',
  code: id,
  name,
  kioskLocked: false,
  counterAgentDisplay: 'NONE',
});
const DASHBOARD: Dashboard = {
  agencyId: 'a1',
  agencyName: 'Agence de Kaloum',
  serviceDay: '2026-12-26',
  generatedAt: '2026-12-26T10:00:00Z',
  waiting: 7,
  inService: 2,
  served: 41,
  noShow: 3,
  cancelled: 1,
  avgWaitMinutes: 4.5,
  avgServiceMinutes: 6.25,
  counters: { open: 3, paused: 1, closed: 2 },
  services: [
    { serviceId: 's-c', prefix: 'C', name: 'Caisse', nameEn: 'Cash desk', waiting: 5, issued: 30, served: 25, noShow: 2, cancelled: 0, transferred: 1, avgWaitMinutes: 5, avgServiceMinutes: 4 },
  ],
  agents: [{ agentId: 'u2', fullName: 'Mamadou Camara', served: 18, rejected: 2, ignored: 4, noShow: 1, avgServiceMinutes: 5.5 }],
};
const QUEUE: Ticket[] = [
  {
    id: 't9', agencyId: 'a1', number: 'C-012', serviceId: 's-c', priority: 'EMERGENCY', status: 'WAITING', language: 'fr',
    callCount: 0, counterId: null, agentId: null, offeredToUserId: null, offerExpiresAt: null,
    createdAt: new Date(Date.now() - 12 * 60_000).toISOString(), calledAt: null, servingAt: null, closedAt: null,
  },
];
const HELD: Ticket = { ...QUEUE[0], id: 't7', number: 'K-003', serviceId: 's-k', priority: 'NORMAL', status: 'ON_HOLD', callCount: 3 };
const DEVICES: Device[] = [
  { id: 'd1', agencyId: 'a1', type: 'KIOSK', name: 'Borne entrée', lastSeenAt: null, state: null, online: false, problems: [] },
  { id: 'd2', agencyId: 'a1', type: 'KIOSK', name: 'Borne étage', lastSeenAt: '2026-12-26T10:00:00Z', state: null, online: true, problems: ['PAPER_LOW'] },
];

const SYNC_OFF: SyncStatus = { mode: 'agency', enabled: false, pending: 0, lastAttemptAt: null, lastSuccessAt: null, lastError: null };

describe('Supervision en direct (slides 6 et 12)', () => {
  let fixture: ComponentFixture<SupervisionPage>;
  let http: HttpTestingController;
  let el: HTMLElement;
  let sockets: FakeSocket[];

  const toasts = (kind?: ToastKind) =>
    TestBed.inject(Toaster)
      .items()
      .filter((t) => !kind || t.kind === kind)
      .map((t) => (t.text ? `${t.title} — ${t.text}` : t.title));
  const flush = async () => {
    for (let i = 0; i < 3; i++) {
      await Promise.resolve();
      await fixture.whenStable();
    }
    fixture.detectChanges();
  };
  const button = (label: string, root: ParentNode = el) =>
    [...root.querySelectorAll('button')].find((b) => b.textContent?.trim().includes(label)) as HTMLButtonElement | undefined;

  const create = async (roles: Role[], agencyId: string | null, agencies = [agency('a1', 'Agence de Kaloum')]) => {
    sockets = [];
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SOCKET_FACTORY, useValue: fakeSocketFactory(sockets) },
      ],
    });
    TestBed.inject(AuthStore).setUser({
      id: 'u1', email: 'chef@b.c', fullName: 'Fatoumata Sylla', roles, organizationId: 'o1', agencyId, active: true,
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(SupervisionPage);
    el = fixture.nativeElement;
    fixture.detectChanges();
    http.expectOne('/api/agencies').flush(agencies);
    await flush();
  };
  const flushAll = async (
    opts: { dashboard?: boolean; devices?: boolean; sync?: SyncStatus } = { dashboard: true, devices: true },
    id = 'a1',
  ) => {
    if (opts.dashboard) http.expectOne(`/api/agencies/${id}/dashboard`).flush(DASHBOARD);
    http.expectOne(`/api/agencies/${id}/queue`).flush(QUEUE);
    if (opts.devices) {
      http.expectOne(`/api/agencies/${id}/devices`).flush(DEVICES);
      http.expectOne('/api/sync/status').flush(opts.sync ?? SYNC_OFF);
    }
    await flush();
  };

  afterEach(() => http.verify());

  it('chef d’agence : indicateurs du jour, services, agents (dont propositions ignorées)', async () => {
    await create(['SUPERVISOR'], 'a1');
    await flushAll();
    const kpi = (name: string) => el.querySelector(`[data-kpi="${name}"]`)?.textContent ?? '';
    expect(kpi('waiting')).toContain('7');
    expect(kpi('served')).toContain('41');
    expect(kpi('avgWait')).toContain('4,5 min');
    expect(kpi('counters')).toContain('3');
    const countersLabel = el.querySelector('[data-kpi="counters"] .label')!.textContent!;
    expect(countersLabel.replace(/\s+/g, ' ').trim()).toBe('guichets ouverts, 1 en pause');
    expect(el.querySelector('[data-testid="services"]')!.textContent).toContain('Caisse');
    const agents = el.querySelector('[data-testid="agents"]')!.textContent!;
    expect(agents).toContain('Mamadou Camara');
    expect(agents).toContain('4');
  });

  it('file en cours : numéro, priorité, minutes d’attente', async () => {
    await create(['SUPERVISOR'], 'a1');
    await flushAll();
    const q = el.querySelector('[data-testid="queue"]')!.textContent!;
    expect(q).toContain('C-012');
    expect(q).toContain('Urgence');
    expect(q).toMatch(/12\s*min/);
  });

  it('clients mis de côté : listés à part ; l’accueil les remet en file ou annule avec un commentaire', async () => {
    await create(['RECEPTION'], 'a1');
    http.expectOne('/api/agencies/a1/queue').flush([...QUEUE, HELD]);
    await flush();
    const held = el.querySelector('[data-testid="held"]')!;
    expect(held.textContent).toContain('K-003');
    expect(el.querySelector('[data-testid="queue"]')!.textContent).not.toContain('K-003');

    button('Remettre en file', held)!.click();
    await flush();
    http.expectOne('/api/tickets/t7/requeue').flush({ ...HELD, status: 'WAITING' });
    await flush();
    expect(toasts('success')).toEqual(['K-003 remis en file — Il sera proposé au prochain agent libre de son service.']);
    http.expectOne('/api/agencies/a1/queue').flush([...QUEUE, HELD]);
    await flush();

    button('Annuler', el.querySelector('[data-testid="held"]')!)!.click();
    await flush();
    const confirm = () => button('Confirmer l’annulation', el.querySelector('[data-testid="held"]')!)!;
    expect(confirm().disabled).toBe(true);
    const input = el.querySelector<HTMLInputElement>('input[name=cancelComment]')!;
    input.value = 'Client reparti';
    input.dispatchEvent(new Event('input'));
    await flush();
    confirm().click();
    await flush();
    const req = http.expectOne('/api/tickets/t7/cancel');
    expect(req.request.body).toEqual({ comment: 'Client reparti' });
    req.flush({ ...HELD, status: 'CANCELLED' });
    await flush();
    expect(toasts('success')).toContain('K-003 annulé — Le client devra reprendre un ticket à la borne.');
    http.expectOne('/api/agencies/a1/queue').flush(QUEUE);
    await flush();
    expect(el.querySelector('[data-testid="held"]')!).toBeNull();
  });

  it("l'audit voit les clients mis de côté sans pouvoir agir", async () => {
    await create(['AUDITOR'], 'a1');
    http.expectOne('/api/agencies/a1/dashboard').flush(DASHBOARD);
    http.expectOne('/api/agencies/a1/queue').flush([HELD]);
    await flush();
    expect(el.querySelector('[data-testid="held"]')!.textContent).toContain('K-003');
    expect(button('Remettre en file')).toBeUndefined();
  });

  it('équipements : hors ligne et problèmes d’imprimante signalés', async () => {
    await create(['SUPERVISOR'], 'a1');
    await flushAll();
    const d = el.querySelector('[data-testid="devices"]')!.textContent!;
    expect(d).toContain('Borne entrée');
    expect(d).toContain('Hors ligne');
    expect(d).toContain('Papier bientôt épuisé');
  });

  it('mise à jour en direct : un changement de file recharge, regroupé', async () => {
    await create(['SUPERVISOR'], 'a1');
    await flushAll();
    sockets[0].serverEmit('queue.changed', { agencyId: 'a1' });
    sockets[0].serverEmit('queue.changed', { agencyId: 'a1' });
    sockets[0].serverEmit('queue.changed', { agencyId: 'autre-agence' });
    await new Promise((r) => setTimeout(r, 600));
    await flushAll({ dashboard: true, devices: false });
  });

  it('rafraîchissement de secours toutes les 30 s', async () => {
    const spy = vi.spyOn(window, 'setInterval');
    await create(['SUPERVISOR'], 'a1');
    await flushAll();
    const call = spy.mock.calls.find(([, ms]) => ms === 30_000);
    expect(call).toBeDefined();
    (call![0] as () => void)();
    await flushAll();
    spy.mockRestore();
  });

  it('alerte équipement : bandeau et liste rechargée', async () => {
    await create(['SUPERVISOR'], 'a1');
    await flushAll();
    sockets[0].serverEmit('device.alert', { device: { id: 'd1', name: 'Borne entrée', type: 'KIOSK' }, problems: ['PAPER_OUT'] });
    await flush();
    expect(el.querySelector('[role="alert"]')!.textContent).toContain('Borne entrée : Plus de papier');
    http.expectOne('/api/agencies/a1/devices').flush(DEVICES);
    await flush();
  });

  describe('Envoi au cloud', () => {
    const sync = (over: Partial<SyncStatus>): SyncStatus => ({ ...SYNC_OFF, enabled: true, ...over });
    const text = () => el.querySelector('[data-testid="sync"]')?.textContent?.replace(/\s+/g, ' ') ?? null;

    it('en échec : le dit, avec le nombre d’événements gardés sur le serveur de l’agence', async () => {
      await create(['SUPERVISOR'], 'a1');
      await flushAll({ dashboard: true, devices: true, sync: sync({ pending: 12, lastError: 'serveur central injoignable (connexion Internet de l’agence ou adresse du serveur central)' }) });
      expect(text()).toContain('en échec');
      expect(text()).toContain('serveur central injoignable');
      expect(text()).toContain('12 événements en attente');
      expect(el.querySelector('[data-testid="sync"]')!.classList).toContain('bad');
    });

    it('à jour : heure du dernier envoi réussi', async () => {
      await create(['SUPERVISOR'], 'a1');
      await flushAll({ dashboard: true, devices: true, sync: sync({ lastSuccessAt: '2026-12-26T09:41:00' }) });
      expect(text()).toContain('à jour');
      expect(text()).toContain('09:41');
    });

    it('non configuré (agence autonome ou serveur central) : rien n’est affiché', async () => {
      await create(['SUPERVISOR'], 'a1');
      await flushAll();
      expect(text()).toBeNull();
    });
  });

  it('rapport Excel de la période choisie', async () => {
    const createObjectURL = vi.fn(() => 'blob:x');
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    await create(['SUPERVISOR'], 'a1');
    await flushAll();
    const from = el.querySelector<HTMLInputElement>('input[name=from]')!;
    from.value = '2026-12-01';
    from.dispatchEvent(new Event('input'));
    const to = el.querySelector<HTMLInputElement>('input[name=to]')!;
    to.value = '2026-12-26';
    to.dispatchEvent(new Event('input'));
    await flush();
    button('Télécharger Excel')!.click();
    await flush();
    const req = http.expectOne('/api/agencies/a1/reports?from=2026-12-01&to=2026-12-26&format=xlsx');
    expect(req.request.responseType).toBe('blob');
    req.flush(new Blob(['x']));
    await flush();
    expect(createObjectURL).toHaveBeenCalled();
    expect(toasts('success')).toEqual([
      'Rapport Excel téléchargé — Du 01/12/2026 au 26/12/2026 : rapport-a1-2026-12-01-2026-12-26.xlsx, dans le dossier Téléchargements.',
    ]);
  });

  it('rapport refusé : le message du serveur, lu dans la réponse', async () => {
    await create(['SUPERVISOR'], 'a1');
    await flushAll();
    button('Télécharger PDF')!.click();
    await flush();
    const body = new Blob([JSON.stringify({ message: 'Période trop longue : un an au plus' })], { type: 'application/json' });
    http.expectOne((r) => r.url.startsWith('/api/agencies/a1/reports')).flush(body, { status: 400, statusText: 'Bad Request' });
    for (let i = 0; i < 5; i++) await flush();
    expect(toasts('error')).toEqual(['Rapport non produit — Période trop longue : un an au plus']);
  });

  it('accueil : voit la file, pas les indicateurs ni les équipements', async () => {
    await create(['RECEPTION'], 'a1');
    await flushAll({ dashboard: false, devices: false });
    expect(el.querySelector('[data-testid="queue"]')).not.toBeNull();
    expect(el.querySelector('[data-kpi="served"]')).toBeNull();
    expect(el.querySelector('[data-testid="devices"]')).toBeNull();
  });

  it('administrateur du client : choisit l’agence à superviser', async () => {
    await create(['ADMIN'], null, [agency('a1', 'Agence de Kaloum'), agency('a2', 'Agence de Matam')]);
    await flushAll();
    const select = el.querySelector<HTMLSelectElement>('select[name=agency]')!;
    select.value = 'a2';
    select.dispatchEvent(new Event('change'));
    await flush();
    await flushAll(undefined, 'a2');
    expect(sockets.length).toBe(1);
    expect(sockets[0].emitted).toContainEqual(['agency.watch', { agencyId: 'a2' }]);
  });

  it('interface en anglais : indicateurs, file, équipements et nom anglais des services', async () => {
    await create(['SUPERVISOR'], 'a1');
    await flushAll();
    TestBed.inject(I18n).use('en');
    await flush();
    const kpi = (name: string) => el.querySelector(`[data-kpi="${name}"]`)?.textContent ?? '';
    expect(kpi('waiting')).toContain('people waiting');
    expect(kpi('avgWait')).toContain('4.5 min');
    expect(el.querySelector('[data-kpi="counters"] .label')!.textContent!.replace(/\s+/g, ' ').trim()).toBe('counters open, 1 paused');
    const q = el.querySelector('[data-testid="queue"]')!.textContent!;
    expect(q).toContain('Current queue');
    expect(q).toContain('Emergency');
    expect(q).toContain('Waiting');
    expect(el.querySelector('[data-testid="services"]')!.textContent).toContain('Cash desk');
    const d = el.querySelector('[data-testid="devices"]')!.textContent!;
    expect(d).toContain('Offline');
    expect(d).toContain('Paper running low');
    expect(button('Download Excel')).toBeTruthy();
  });
});
