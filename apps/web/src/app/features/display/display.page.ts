import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, OnDestroy, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RealtimeEvent } from '@qms/shared';
import { Announcer } from '../../core/announcer';
import { Api } from '../../core/api';
import { BrandTheme } from '../../core/brand-theme';
import { DeviceStore } from '../../core/device.store';
import type { Call } from '../../core/models';
import { Realtime, type RealtimeConnection } from '../../core/realtime';
import { displayAuth } from '../../core/realtime-auth';
import { Icon } from '../../ui/icon';

const KEEP = 5;

/** Grand écran d'appel : dernier appel en évidence, 4 appels précédents, annonce sonore. */
@Component({
  selector: 'app-display',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './display.page.html',
  styleUrl: './display.page.scss',
})
export class DisplayPage implements OnInit, OnDestroy {
  readonly agencyId = input.required<string>();

  private readonly api = inject(Api);
  private readonly theme = inject(BrandTheme);
  private readonly realtime = inject(Realtime);
  private readonly announcer = inject(Announcer);
  private readonly device = inject(DeviceStore);
  private readonly destroyRef = inject(DestroyRef);

  private readonly calls = signal<Call[]>([]);
  protected readonly current = computed(() => this.calls()[0] ?? null);
  protected readonly previous = computed(() => this.calls().slice(1, KEEP));
  protected readonly now = signal(new Date());
  protected conn?: RealtimeConnection;
  private clock?: ReturnType<typeof setInterval>;

  ngOnInit(): void {
    this.device.captureFromUrl();
    void this.reload();
    void this.theme.forAgency(this.agencyId());
    this.conn = this.realtime.connect(displayAuth(this.device, this.agencyId()), this.destroyRef);
    this.conn.onConnect(() => void this.reload());
    this.conn
      .on<Call>(RealtimeEvent.TICKET_CALLED)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((c) => this.onCall(c));
    this.clock = setInterval(() => this.now.set(new Date()), 15_000);
  }

  ngOnDestroy(): void {
    this.theme.reset();
    clearInterval(this.clock);
  }

  private onCall(c: Call): void {
    this.calls.update((list) => [c, ...list.filter((x) => x.ticketId !== c.ticketId)].slice(0, KEEP));
    this.announcer.announce(c);
  }

  private async reload(): Promise<void> {
    try {
      const s = await this.api.display(this.agencyId());
      this.calls.set(s.recent.slice(0, KEEP));
    } catch {
      /* serveur momentanément injoignable : on garde l'affichage, la reconnexion rechargera */
    }
  }
}
