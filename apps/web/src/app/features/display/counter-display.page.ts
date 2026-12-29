import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, OnDestroy, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { merge } from 'rxjs';
import { RealtimeEvent } from '@qms/shared';
import { Api } from '../../core/api';
import { BrandTheme } from '../../core/brand-theme';
import { DeviceStore } from '../../core/device.store';
import type { CounterDisplayState } from '../../core/models';
import { Realtime } from '../../core/realtime';
import { displayAuth } from '../../core/realtime-auth';
import { type I18nKey, translate } from '../../core/i18n';
import type { Call } from '../../core/models';
import { Flaps } from '../../ui/flaps';

/**
 * Écran de guichet (10-22 pouces) : libellé, état, numéro en cours, agent présent (si l'agence
 * l'affiche). Le numéro appelé s'affiche dans la langue du ticket ; le reste en français et en anglais.
 */
@Component({
  selector: 'app-counter-display',
  imports: [Flaps],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (state(); as s) {
      <main class="counter" [class.closed]="s.status === 'CLOSED'" [class.paused]="s.status === 'PAUSED'">
        <header class="top">
          <p class="label">{{ s.label }}</p>
          <p class="state"><span class="dot"></span>{{ both('counter.status.' + s.status) }}</p>
        </header>
        <section class="center">
          @if (s.status === 'OPEN') {
            @if (s.current; as c) {
              <div class="call" [attr.lang]="lang(c)">
                <p class="caption">{{ say(c, 'counter.called') }}</p>
                <app-flaps class="number" [value]="c.number" />
                <p class="service">{{ c.serviceName }}</p>
              </div>
            } @else {
              <p class="free">{{ fr('counter.status.OPEN') }}</p>
              <p class="service">{{ fr('counter.next') }}<span class="en" lang="en">{{ en('counter.next') }}</span></p>
            }
          } @else {
            <p class="free">{{ fr('counter.status.' + s.status) }}<span class="en" lang="en">{{ en('counter.status.' + s.status) }}</span></p>
            @if (s.status === 'CLOSED') {
              <p class="service">{{ fr('counter.closedHelp') }}<span class="en" lang="en">{{ en('counter.closedHelp') }}</span></p>
            }
          }
        </section>
        @if (s.agent; as a) {
          <footer class="agent" data-testid="agent">
            @if (a.photoUrl) {
              <img [src]="a.photoUrl" alt="" width="96" height="96" />
            } @else {
              <span class="initial" aria-hidden="true">{{ a.name.charAt(0) }}</span>
            }
            <span class="name">{{ a.name }}</span>
          </footer>
        }
      </main>
    }
  `,
  styles: `
    :host { display: block; height: 100dvh; background: var(--brand); color: var(--brand-ink); overflow: hidden; }
    .counter {
      height: 100%; display: grid; grid-template-rows: auto 1fr auto; padding: 3.5vh 4vw;
      background: radial-gradient(120% 80% at 50% 45%, color-mix(in srgb, var(--brand) 86%, #fff) 0%, var(--brand) 70%);
    }
    .counter p { margin: 0; }
    .top { display: flex; justify-content: space-between; align-items: center; gap: 2vw; }
    .label { font-size: clamp(1.5rem, 6vw, 5rem); font-weight: 800; letter-spacing: -0.01em; }
    .state {
      display: inline-flex; align-items: center; gap: 0.6em; padding: 0.35em 0.9em; border-radius: 999px;
      font-size: clamp(1rem, 2.6vw, 2rem); font-weight: 700; background: rgba(46, 204, 113, 0.16); color: #7ff0b0;
    }
    .state .dot { width: 0.6em; height: 0.6em; border-radius: 50%; background: currentColor; }
    .paused .state { background: rgba(255, 199, 44, 0.16); color: var(--signal); }
    .closed .state { background: rgba(255, 120, 120, 0.16); color: #ffb4b4; }
    .center { display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center; gap: 1.2vh; }
    .caption { font-size: clamp(1rem, 3vw, 2.4rem); font-weight: 600; color: color-mix(in srgb, var(--brand-ink) 65%, transparent); }
    .call { display: contents; }
    .number {
      --flap-bg: color-mix(in srgb, var(--brand-ink) 9%, var(--brand)); --flap-split: var(--brand);
      font-size: clamp(3.5rem, min(19vw, 40vh), 19rem);
    }
    .en { display: block; font-size: 0.45em; font-weight: 500; margin-top: 0.4em; color: color-mix(in srgb, var(--brand-ink) 62%, transparent); }
    .service .en { font-size: 0.7em; }
    .service { font-size: clamp(1.25rem, 4.5vw, 3.5rem); color: color-mix(in srgb, var(--brand-ink) 82%, transparent); }
    .free { font-size: clamp(2.5rem, 14vw, 11rem); font-weight: 800; line-height: 1; }
    .closed { background: radial-gradient(120% 80% at 50% 45%, #4a2638 0%, #2e1622 75%); }
    .closed .free { color: #ffc2c2; }
    .paused .free { color: var(--signal); }
    .agent {
      justify-self: center; display: inline-flex; align-items: center; gap: 1.2vw;
      padding: 0.8vh 2.2vw 0.8vh 0.8vh; border-radius: 999px; background: color-mix(in srgb, var(--brand-ink) 8%, transparent);
      border: 1px solid color-mix(in srgb, var(--brand-ink) 14%, transparent);
    }
    .agent img, .agent .initial {
      width: clamp(3rem, 9vh, 7rem); height: clamp(3rem, 9vh, 7rem); border-radius: 50%; object-fit: cover; flex: none;
    }
    .agent .initial {
      display: grid; place-items: center; background: var(--signal); color: var(--signal-ink);
      font-size: clamp(1.5rem, 4.5vh, 3.5rem); font-weight: 800;
    }
    .agent .name { font-size: clamp(1.25rem, 4.5vh, 3.5rem); font-weight: 700; }
  `,
})
export class CounterDisplayPage implements OnInit, OnDestroy {
  readonly agencyId = input.required<string>();
  readonly counterId = input.required<string>();

  private readonly api = inject(Api);
  private readonly theme = inject(BrandTheme);
  private readonly realtime = inject(Realtime);
  private readonly device = inject(DeviceStore);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly state = signal<CounterDisplayState | null>(null);
  protected readonly fr = (key: string) => translate('fr', key as I18nKey);
  protected readonly en = (key: string) => translate('en', key as I18nKey);
  /** « Ouvert / Open » : l'état se lit dans les deux langues. */
  protected both(key: string): string {
    return `${this.fr(key)} / ${this.en(key)}`;
  }
  protected lang(c: Call): 'fr' | 'en' {
    return c.language === 'en' ? 'en' : 'fr';
  }
  protected say(c: Call, key: I18nKey): string {
    return translate(this.lang(c), key);
  }
  private pending?: ReturnType<typeof setTimeout>;

  ngOnInit(): void {
    this.device.captureFromUrl();
    void this.reload();
    void this.theme.forAgency(this.agencyId());
    const conn = this.realtime.connect(displayAuth(this.device, this.agencyId()), this.destroyRef);
    conn.onConnect(() => this.schedule());
    merge(conn.on(RealtimeEvent.QUEUE_CHANGED), conn.on(RealtimeEvent.TICKET_CALLED))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.schedule());
  }

  ngOnDestroy(): void {
    this.theme.reset();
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
