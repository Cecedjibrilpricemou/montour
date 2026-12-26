import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  OnDestroy,
  OnInit,
  signal,
} from '@angular/core';
import type { Language, TicketPriority } from '@qms/shared';
import { Api } from '../../core/api';
import { BrandTheme } from '../../core/brand-theme';
import { apiMessage } from '../../core/auth.store';
import { DeviceStore } from '../../core/device.store';
import { LANGUAGE_NAMES, PRIORITY_LABELS, SELF_SERVICE_PRIORITIES, tr } from '../../core/labels';
import type { KioskConfig, KioskService, TicketReceipt } from '../../core/models';
import { TicketPrinter } from '../../core/ticket-printer';
import { Icon } from '../../ui/icon';

type Step = 'language' | 'service' | 'priority' | 'ticket' | 'error';

/** Délai sans action avant le retour à l'accueil (slide 12). */
export const IDLE_MS = 30_000;

const PRIORITY_ICONS: Partial<Record<TicketPriority, string>> = {
  NORMAL: 'none',
  ELDERLY: 'elderly',
  PREGNANT: 'pregnant',
  DISABLED: 'disabled',
  EMERGENCY: 'emergency',
};

/**
 * Borne tactile : langue → service → priorité éventuelle → ticket imprimé.
 * Grandes tuiles et pictogrammes ; retour à l'accueil après 30 s sans action.
 */
@Component({
  selector: 'app-kiosk',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './kiosk.page.html',
  styleUrl: './kiosk.page.scss',
  host: {
    '(pointerdown)': 'restartIdle()',
    '(keydown)': 'restartIdle()',
  },
})
export class KioskPage implements OnInit, OnDestroy {
  readonly agencyId = input.required<string>();

  private readonly api = inject(Api);
  private readonly theme = inject(BrandTheme);
  private readonly printer = inject(TicketPrinter);
  protected readonly printFailed = signal(false);
  private readonly device = inject(DeviceStore);

  protected readonly config = signal<KioskConfig | null>(null);
  protected readonly step = signal<Step>('language');
  protected readonly lang = signal<Language>('fr');
  protected readonly service = signal<KioskService | null>(null);
  protected readonly priority = signal<TicketPriority>('NORMAL');
  protected readonly receipt = signal<TicketReceipt | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly unavailable = signal(false);

  protected readonly languageNames = LANGUAGE_NAMES;
  protected readonly priorityLabels = PRIORITY_LABELS;
  protected readonly priorityIcons = PRIORITY_ICONS;
  protected readonly tr = tr;

  protected readonly priorities = computed<TicketPriority[]>(() =>
    (this.config()?.priorities ?? []).filter((p) => SELF_SERVICE_PRIORITIES.includes(p)),
  );

  private idleTimer?: ReturnType<typeof setTimeout>;
  private retryTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    // Chaque changement d'écran relance le compte à rebours d'inactivité.
    effect(() => {
      this.step();
      this.restartIdle();
    });
  }

  ngOnInit(): void {
    this.device.captureFromUrl();
    void this.load();
    void this.theme.forAgency(this.agencyId());
  }

  ngOnDestroy(): void {
    this.theme.reset();
    clearTimeout(this.idleTimer);
    clearTimeout(this.retryTimer);
  }

  protected restartIdle(): void {
    clearTimeout(this.idleTimer);
    if (this.step() === 'language') return;
    this.idleTimer = setTimeout(() => this.home(), IDLE_MS);
  }

  protected home(): void {
    this.step.set('language');
    this.service.set(null);
    this.priority.set('NORMAL');
    this.receipt.set(null);
    this.error.set(null);
  }

  protected chooseLanguage(l: Language): void {
    this.lang.set(l);
    this.step.set('service');
  }

  protected chooseService(s: KioskService): void {
    this.service.set(s);
    if (this.priorities().length) this.step.set('priority');
    else void this.take('NORMAL');
  }

  protected back(): void {
    this.step.set(this.step() === 'priority' ? 'service' : 'language');
  }

  protected async take(priority: TicketPriority): Promise<void> {
    const s = this.service();
    const cfg = this.config();
    if (!s || !cfg || this.busy()) return;
    this.priority.set(priority);
    this.busy.set(true);
    this.error.set(null);
    try {
      const r = await this.api.takeTicket(this.agencyId(), { serviceId: s.id, priority, language: this.lang() });
      this.printFailed.set(false);
      this.receipt.set(r);
      this.step.set('ticket');
      // Panne d'imprimante : le ticket reste valable, le visiteur note son numéro ;
      // la supervision est alertée par le signe de vie de la borne.
      await this.printer.print(r, cfg.agencyName).catch(() => this.printFailed.set(true));
    } catch (e) {
      this.error.set(apiMessage(e, 'La borne ne joint plus le serveur. Adressez-vous à l’accueil.'));
      this.step.set('error');
    } finally {
      this.busy.set(false);
    }
  }

  protected retry(): void {
    void this.take(this.priority());
  }

  private async load(): Promise<void> {
    try {
      this.config.set(await this.api.kiosk(this.agencyId()));
      this.unavailable.set(false);
    } catch {
      // Serveur local indisponible (coupure, redémarrage) : nouvel essai toutes les 10 s.
      this.unavailable.set(true);
      this.retryTimer = setTimeout(() => void this.load(), 10_000);
    }
  }
}
