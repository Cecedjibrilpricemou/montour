import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, OnDestroy, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RealtimeEvent, type UiLanguage } from '@qms/shared';
import { Announcer } from '../../core/announcer';
import { Api } from '../../core/api';
import { BrandTheme } from '../../core/brand-theme';
import { DeviceStore } from '../../core/device.store';
import { type I18nKey, translate } from '../../core/i18n';
import type { Call, ServiceWaiting } from '../../core/models';
import { Realtime, type RealtimeConnection } from '../../core/realtime';
import { displayAuth } from '../../core/realtime-auth';
import { Flaps } from '../../ui/flaps';
import { Icon } from '../../ui/icon';

const KEEP = 5;

/**
 * Grand écran d'appel : dernier appel en évidence (numéro en tuiles, service, guichet), 4 appels
 * précédents, bandeau des personnes en attente. L'appel s'affiche et s'annonce dans la langue
 * choisie à la borne ; le reste de l'écran est en français et en anglais.
 */
@Component({
  selector: 'app-display',
  imports: [Icon, Flaps],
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
  protected readonly agencyName = signal('');
  protected readonly waiting = signal<ServiceWaiting[]>([]);
  protected readonly now = signal(new Date());
  protected conn?: RealtimeConnection;
  private clock?: ReturnType<typeof setInterval>;
  private pending?: ReturnType<typeof setTimeout>;

  protected readonly fr = (key: I18nKey) => translate('fr', key);
  protected readonly en = (key: I18nKey) => translate('en', key);
  /** Langue de l'appel : celle du ticket (français pour les anciens tickets en langue locale). */
  protected lang(c: Call): UiLanguage {
    return c.language === 'en' ? 'en' : 'fr';
  }
  protected say(c: Call, key: I18nKey): string {
    return translate(this.lang(c), key);
  }
  /** Lettre du service, comme sur le ticket et la borne. */
  protected letter(number: string): string {
    return number.split('-')[0] ?? '';
  }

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
    // Bandeau des personnes en attente : rechargé quand la file change (rafales regroupées).
    this.conn
      .on(RealtimeEvent.QUEUE_CHANGED)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.schedule());
    this.clock = setInterval(() => this.now.set(new Date()), 15_000);
  }

  ngOnDestroy(): void {
    this.theme.reset();
    clearInterval(this.clock);
    clearTimeout(this.pending);
  }

  private schedule(): void {
    clearTimeout(this.pending);
    this.pending = setTimeout(() => void this.reload(), 500);
  }

  private onCall(c: Call): void {
    this.calls.update((list) => [c, ...list.filter((x) => x.ticketId !== c.ticketId)].slice(0, KEEP));
    this.announcer.announce(c);
  }

  private async reload(): Promise<void> {
    try {
      const s = await this.api.display(this.agencyId());
      this.calls.set(s.recent.slice(0, KEEP));
      this.agencyName.set(s.agencyName ?? '');
      this.waiting.set(s.waiting ?? []);
    } catch {
      /* serveur momentanément injoignable : on garde l'affichage, la reconnexion rechargera */
    }
  }
}
