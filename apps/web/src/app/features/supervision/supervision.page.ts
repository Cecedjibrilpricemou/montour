import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RealtimeEvent, type UiLanguage } from '@qms/shared';
import { Api } from '../../core/api';
import { Toaster } from '../../core/toast';
import { apiMessage, AuthStore } from '../../core/auth.store';
import { I18n, translate, type I18nKey } from '../../core/i18n';
import type { Agency, Dashboard, Device, SyncStatus, Ticket } from '../../core/models';
import { Realtime, type RealtimeConnection } from '../../core/realtime';
import { Icon } from '../../ui/icon';

/** Rafraîchissement de secours si un événement temps réel est perdu. */
const FALLBACK_REFRESH_MS = 30_000;
/** Regroupe les rafales de changements de file (heure de pointe). */
/**
 * Un fichier demandé (responseType blob) revient en erreur sous forme de Blob : on y lit le
 * message JSON du serveur pour l'afficher tel quel.
 */
async function blobError(e: unknown, lang: UiLanguage): Promise<unknown> {
  if (!(e instanceof HttpErrorResponse) || !(e.error instanceof Blob)) return e;
  try {
    const body = JSON.parse(await e.error.text()) as unknown;
    return new HttpErrorResponse({ status: e.status, statusText: e.statusText, error: body, url: e.url ?? undefined });
  } catch {
    return new HttpErrorResponse({ status: e.status, statusText: e.statusText, error: { message: translate(lang, 'sup.reportError') } });
  }
}

const DEBOUNCE_MS = 500;

interface DeviceAlert {
  id: number;
  text: string;
}

/** Date du jour au format AAAA-MM-JJ, heure locale de l'agence. */
function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Supervision en direct (slides 6, 12 et 18) : indicateurs du jour, file en cours, guichets,
 * agents, équipements, rapports Excel / PDF. L'accueil ne voit que la file.
 */
@Component({
  selector: 'app-supervision',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, Icon],
  templateUrl: './supervision.page.html',
  styleUrl: './supervision.page.scss',
})
export class SupervisionPage implements OnInit, OnDestroy {
  private readonly api = inject(Api);
  private readonly toast = inject(Toaster);
  private readonly auth = inject(AuthStore);
  private readonly realtime = inject(Realtime);
  private readonly destroyRef = inject(DestroyRef);
  private readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;
  protected readonly tn = this.i18n.tn;

  protected readonly user = this.auth.user;
  protected readonly canDashboard = computed(() => this.auth.hasRole('SUPERVISOR', 'ADMIN', 'AUDITOR'));
  protected readonly canDevices = computed(() => this.auth.hasRole('SUPERVISOR', 'ADMIN'));
  /** Remise en file et annulation des clients mis de côté (accueil, chef d'agence). */
  protected readonly canHandleHeld = computed(() => this.auth.hasRole('RECEPTION', 'SUPERVISOR'));

  protected readonly agencies = signal<Agency[]>([]);
  protected readonly agencyId = signal<string | null>(null);
  protected readonly agency = computed(() => this.agencies().find((a) => a.id === this.agencyId()) ?? null);
  protected readonly dashboard = signal<Dashboard | null>(null);
  protected readonly queue = signal<Ticket[]>([]);
  protected readonly inQueue = computed(() => this.queue().filter((t) => t.status !== 'ON_HOLD'));
  protected readonly held = computed(() => this.queue().filter((t) => t.status === 'ON_HOLD'));
  protected readonly cancelling = signal<string | null>(null);
  protected readonly cancelComment = signal('');
  protected readonly acting = signal(false);
  protected readonly devices = signal<Device[]>([]);
  /** Envoi vers le serveur central ; null si non configuré (agence autonome) ou illisible. */
  protected readonly sync = signal<SyncStatus | null>(null);
  protected readonly alerts = signal<DeviceAlert[]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly updatedAt = signal<Date | null>(null);
  protected readonly connected = signal(true);
  private readonly now = signal(Date.now());

  protected readonly from = signal(today());
  protected readonly to = signal(today());
  protected readonly downloading = signal<'xlsx' | 'pdf' | null>(null);

  protected readonly serviceNames = computed(
    () => {
      const en = this.i18n.lang() === 'en';
      return new Map((this.dashboard()?.services ?? []).map((s) => [s.serviceId, (en && s.nameEn) || s.name]));
    },
  );
  private readonly serviceColors = computed(
    () => new Map((this.dashboard()?.services ?? []).map((s) => [s.serviceId, s.color ?? null])),
  );
  protected serviceColor(id: string): string | null {
    return this.serviceColors().get(id) ?? null;
  }
  protected readonly devicesDown = computed(() => this.devices().filter((d) => !d.online || d.problems.length).length);

  protected minutes(n: number): string {
    return this.t('common.minutes', { n: n.toLocaleString(this.i18n.locale(), { maximumFractionDigits: 1 }) });
  }
  protected priorityLabel(p: string): string {
    return this.t(`priority.${p}` as I18nKey);
  }
  protected statusLabel(s: string): string {
    return this.t(`ticket.status.${s}` as I18nKey);
  }
  protected problemLabel(p: string): string {
    const key = `problem.${p}` as I18nKey;
    const text = this.t(key);
    return text === key ? p : text;
  }

  private conn?: RealtimeConnection;
  private pending?: ReturnType<typeof setTimeout>;
  private interval?: ReturnType<typeof setInterval>;
  private alertSeq = 0;

  async ngOnInit(): Promise<void> {
    try {
      const list = await this.api.agencies();
      this.agencies.set(list);
      const mine = this.user()?.agencyId;
      this.agencyId.set(list.find((a) => a.id === mine)?.id ?? list[0]?.id ?? null);
    } catch (e) {
      this.error.set(apiMessage(e));
      return;
    }
    if (!this.agencyId()) {
      this.error.set(this.t('sup.noAgency'));
      return;
    }
    void this.reload(true);
    this.listen();
    this.interval = setInterval(() => void this.reload(true), FALLBACK_REFRESH_MS);
  }

  ngOnDestroy(): void {
    clearTimeout(this.pending);
    clearInterval(this.interval);
  }

  private listen(): void {
    if (!this.auth.isLoggedIn()) return;
    const conn = (this.conn = this.realtime.connect({ staff: true }, this.destroyRef));
    let first = true;
    conn.onConnect(() => {
      this.connected.set(true);
      this.watch();
      if (!first) {
        void this.reload(true);
        this.toast.success(this.t('sup.reconnected'), this.t('sup.reconnectedText'));
      }
      first = false;
    });
    conn
      .on<void>('disconnect')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.connected.set(false));
    conn
      .on<{ agencyId: string }>(RealtimeEvent.QUEUE_CHANGED)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((e) => {
        if (e.agencyId !== this.agencyId()) return;
        clearTimeout(this.pending);
        this.pending = setTimeout(() => void this.reload(false), DEBOUNCE_MS);
      });
    conn
      .on<{ device: { name: string }; problems: string[] }>(RealtimeEvent.DEVICE_ALERT)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((e) => {
        const what = e.problems.map((p) => this.problemLabel(p)).join(', ');
        this.alerts.update((list) => [{ id: ++this.alertSeq, text: `${e.device.name} : ${what}` }, ...list].slice(0, 5));
        if (this.canDevices()) void this.loadDevices();
      });
    this.watch();
  }

  /** Demande au serveur les événements de l'agence suivie (utile à l'administrateur du client). */
  private watch(): void {
    const id = this.agencyId();
    if (id) this.conn?.emit('agency.watch', { agencyId: id });
  }

  protected selectAgency(id: string): void {
    if (id === this.agencyId()) return;
    this.agencyId.set(id);
    this.dashboard.set(null);
    this.queue.set([]);
    this.devices.set([]);
    this.alerts.set([]);
    this.watch();
    void this.reload(true);
  }

  private async reload(withDevices: boolean): Promise<void> {
    const id = this.agencyId();
    if (!id) return;
    try {
      const [dashboard, queue] = await Promise.all([
        this.canDashboard() ? this.api.dashboard(id) : Promise.resolve(null),
        this.api.queue(id),
        withDevices ? this.loadDevices() : Promise.resolve(),
        withDevices ? this.loadSync() : Promise.resolve(),
      ]);
      if (id !== this.agencyId()) return;
      this.dashboard.set(dashboard);
      this.queue.set(queue);
      this.updatedAt.set(new Date());
      this.now.set(Date.now());
      this.error.set(null);
    } catch (e) {
      this.error.set(apiMessage(e));
    }
  }

  private async loadDevices(): Promise<void> {
    const id = this.agencyId();
    if (!id || !this.canDevices()) return;
    const list = await this.api.devices(id);
    if (id === this.agencyId()) this.devices.set(list);
  }

  /** L'état de l'envoi au cloud est secondaire : une erreur ici ne bloque pas la page. */
  private async loadSync(): Promise<void> {
    if (!this.canDevices()) return;
    try {
      const s = await this.api.syncStatus();
      this.sync.set(s.enabled ? s : null);
    } catch {
      this.sync.set(null);
    }
  }

  protected waitedMinutes(t: Ticket): number {
    return Math.max(0, Math.floor((this.now() - Date.parse(t.createdAt)) / 60_000));
  }

  /** Action sur un ticket de la file : notification de réussite ou d'échec, puis file relue. */
  private async act(failure: string, fn: () => Promise<unknown>, title: string, text: string): Promise<void> {
    if (this.acting()) return;
    this.acting.set(true);
    try {
      await fn();
      this.cancelling.set(null);
      this.toast.success(title, text);
    } catch (e) {
      this.toast.failure(failure, e);
    } finally {
      this.acting.set(false);
    }
    await this.reload(false);
  }

  protected requeue = (t: Ticket) =>
    this.act(
      this.t('sup.toast.notRequeued', { number: t.number }),
      () => this.api.requeue(t.id),
      this.t('sup.toast.requeued', { number: t.number }),
      this.t('sup.toast.requeuedText'),
    );

  protected startCancel(t: Ticket): void {
    this.cancelComment.set('');
    this.cancelling.set(t.id);
  }

  protected confirmCancel = (t: Ticket) =>
    this.act(
      this.t('sup.toast.notCancelled', { number: t.number }),
      () => this.api.cancel(t.id, this.cancelComment().trim()),
      this.t('sup.toast.cancelled', { number: t.number }),
      this.t('sup.toast.cancelledText'),
    );

  protected dismiss(id: number): void {
    this.alerts.update((list) => list.filter((a) => a.id !== id));
  }

  protected val(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }

  protected async download(format: 'xlsx' | 'pdf'): Promise<void> {
    const id = this.agencyId();
    if (!id || this.downloading()) return;
    this.downloading.set(format);
    try {
      const blob = await this.api.reportFile(id, this.from(), this.to(), format);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `rapport-${this.agency()?.code ?? 'agence'}-${this.from()}-${this.to()}.${format}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(this.i18n.locale());
      this.toast.success(
        this.t('sup.toast.downloaded', { format: format === 'pdf' ? 'PDF' : 'Excel' }),
        this.t('sup.toast.downloadedText', { from: day(this.from()), to: day(this.to()), file: a.download }),
      );
    } catch (e) {
      this.toast.failure(this.t('sup.toast.notProduced'), await blobError(e, this.i18n.lang()), this.t('sup.toast.noServer'));
    } finally {
      this.downloading.set(null);
    }
  }
}
