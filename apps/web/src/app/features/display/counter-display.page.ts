import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, OnDestroy, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { merge } from 'rxjs';
import { RealtimeEvent } from '@qms/shared';
import { Api } from '../../core/api';
import { DeviceStore } from '../../core/device.store';
import type { CounterDisplayState } from '../../core/models';
import { Realtime } from '../../core/realtime';
import { displayAuth } from '../../core/realtime-auth';

/** Écran de guichet (10-22 pouces) : libellé, numéro en cours, ouvert ou fermé. */
@Component({
  selector: 'app-counter-display',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (state(); as s) {
      <main class="counter" [class.closed]="s.status !== 'OPEN'">
        <p class="label">{{ s.label }}</p>
        @if (s.status === 'OPEN') {
          @if (s.current; as c) {
            <p class="number">{{ c.number }}</p>
            <p class="service">{{ c.serviceName }}</p>
          } @else {
            <p class="free">Ouvert</p>
          }
        } @else {
          <p class="free">{{ s.status === 'PAUSED' ? 'En pause' : 'Fermé' }}</p>
        }
      </main>
    }
  `,
  styles: `
    :host { display: block; height: 100dvh; background: var(--ink); color: #fff; }
    .counter { height: 100%; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center; padding: 4vw; }
    .counter p { margin: 0; }
    .label { font-size: clamp(1.5rem, 6vw, 5rem); font-weight: 700; opacity: .85; }
    .number { font-size: clamp(4rem, 26vw, 20rem); font-weight: 800; line-height: 1; color: var(--signal); letter-spacing: -0.02em; }
    .service { font-size: clamp(1.25rem, 5vw, 3.5rem); opacity: .8; }
    .free { font-size: clamp(2.5rem, 14vw, 10rem); font-weight: 800; }
    .closed { background: #3a2230; }
    .closed .free { color: #ffb4b4; }
  `,
})
export class CounterDisplayPage implements OnInit, OnDestroy {
  readonly agencyId = input.required<string>();
  readonly counterId = input.required<string>();

  private readonly api = inject(Api);
  private readonly realtime = inject(Realtime);
  private readonly device = inject(DeviceStore);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly state = signal<CounterDisplayState | null>(null);
  private pending?: ReturnType<typeof setTimeout>;

  ngOnInit(): void {
    this.device.captureFromUrl();
    void this.reload();
    const conn = this.realtime.connect(displayAuth(this.device, this.agencyId()), this.destroyRef);
    conn.onConnect(() => this.schedule());
    merge(conn.on(RealtimeEvent.QUEUE_CHANGED), conn.on(RealtimeEvent.TICKET_CALLED))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.schedule());
  }

  ngOnDestroy(): void {
    clearTimeout(this.pending);
  }

  /** Regroupe les rafales d'événements en un seul rechargement. */
  private schedule(): void {
    clearTimeout(this.pending);
    this.pending = setTimeout(() => void this.reload(), 250);
  }

  private async reload(): Promise<void> {
    try {
      this.state.set(await this.api.counterDisplay(this.agencyId(), this.counterId()));
    } catch {
      /* injoignable : on garde le dernier état */
    }
  }
}
