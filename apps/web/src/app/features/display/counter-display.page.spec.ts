import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { CounterDisplayPage } from './counter-display.page';
import { SOCKET_FACTORY } from '../../core/realtime';
import { FakeSocket, fakeSocketFactory } from '../../../testing/fake-socket';

describe('Écran de guichet (slides 6 et 12)', () => {
  let fixture: ComponentFixture<CounterDisplayPage>;
  let http: HttpTestingController;
  let el: HTMLElement;
  let sockets: FakeSocket[];
  const url = '/api/agencies/a1/counters/c1/display';

  const flush = async () => {
    await Promise.resolve();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  beforeEach(async () => {
    sockets = [];
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: SOCKET_FACTORY, useValue: fakeSocketFactory(sockets) }],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(CounterDisplayPage);
    fixture.componentRef.setInput('agencyId', 'a1');
    fixture.componentRef.setInput('counterId', 'c1');
    el = fixture.nativeElement;
    fixture.detectChanges();
  });
  afterEach(() => {
    for (const r of http.match('/api/agencies/a1/brand')) r.flush({ color: null, accent: null });
    http.verify();
  });

  it('guichet ouvert : libellé et numéro en cours', async () => {
    http.expectOne(url).flush({
      label: 'Guichet 3',
      status: 'OPEN',
      current: { ticketId: 't1', number: 'C-045', counterLabel: 'Guichet 3', serviceName: 'Caisse', calledAt: '' },
    });
    await flush();
    expect(el.textContent).toContain('Guichet 3');
    expect(el.textContent).toContain('C-045');
    expect(el.textContent).toContain('Caisse');
  });

  it('agent présent : prénom et photo, si l’agence l’affiche', async () => {
    http.expectOne(url).flush({
      label: 'Guichet 3',
      status: 'OPEN',
      current: null,
      agent: { name: 'Mariama D.', photoUrl: '/api/agencies/a1/counters/c1/agent-photo?v=1' },
    });
    await flush();
    expect(el.querySelector('[data-testid=agent]')!.textContent).toContain('Mariama D.');
    const img = el.querySelector<HTMLImageElement>('[data-testid=agent] img')!;
    expect(img.getAttribute('src')).toBe('/api/agencies/a1/counters/c1/agent-photo?v=1');
    expect(img.alt).toBe('');
  });

  it('agent sans photo : initiale à la place', async () => {
    http.expectOne(url).flush({ label: 'Guichet 3', status: 'OPEN', current: null, agent: { name: 'Mariama D.', photoUrl: null } });
    await flush();
    expect(el.querySelector('[data-testid=agent] img')).toBeNull();
    expect(el.querySelector('[data-testid=agent] .initial')!.textContent).toContain('M');
  });

  it('guichet fermé : clairement indiqué', async () => {
    http.expectOne(url).flush({ label: 'Guichet 3', status: 'CLOSED', current: null });
    await flush();
    expect(el.textContent).toContain('Fermé');
  });

  it('se met à jour quand la file change', async () => {
    http.expectOne(url).flush({ label: 'Guichet 3', status: 'CLOSED', current: null });
    await flush();
    sockets[0].serverEmit('queue.changed', { agencyId: 'a1' });
    await new Promise((r) => setTimeout(r, 350));
    http.expectOne(url).flush({ label: 'Guichet 3', status: 'OPEN', current: null });
    await flush();
    expect(el.textContent).toContain('Ouvert');
  });
});
