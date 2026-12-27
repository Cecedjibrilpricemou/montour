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
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import type { Language, TicketPriority } from '@qms/shared';
import { Api } from '../../core/api';
import { BrandTheme } from '../../core/brand-theme';
import { apiMessage } from '../../core/auth.store';
import { DeviceStore } from '../../core/device.store';
import { LANGUAGE_NAMES, PRIORITY_LABELS, SELF_SERVICE_PRIORITIES, tr } from '../../core/labels';
import type { KioskConfig, KioskService, TicketReceipt } from '../../core/models';
import { TicketPrinter } from '../../core/ticket-printer';
import { KioskVoice, priorityPhrase, servicesPhrase, ticketPhrase } from '../../core/kiosk-voice';
import { serviceLayout } from './kiosk-layout';
import { KioskVisitPanel } from './kiosk-visit';
import { KioskWalkInPanel } from './kiosk-walkin';
import { Icon } from '../../ui/icon';

type Step = 'language' | 'service' | 'priority' | 'ticket' | 'error' | 'visit' | 'walkin';

/** Délai sans action avant le retour à l'accueil (slide 12). */
export const IDLE_MS = 30_000;

const PRIORITY_ICONS: Partial<Record<TicketPriority, string>> = {
  NORMAL: 'none',
  ELDERLY: 'elderly',
  PREGNANT: 'pregnant',
  DISABLED: 'disabled',
  EMERGENCY: 'emergency',
};

/** Taille des pictogrammes selon la densité de la grille. */
const ICON_SIZE = { large: 88, medium: 68, compact: 52 } as const;

/**
 * Borne tactile : langue → service → priorité éventuelle → ticket imprimé.
 * Grandes tuiles et pictogrammes, quel que soit le nombre de services (pages au-delà de 12) ;
 * voix en français ; retour à l'accueil après 30 s sans action.
 */
@Component({
  selector: 'app-kiosk',
  imports: [Icon, NgTemplateOutlet, KioskVisitPanel, KioskWalkInPanel],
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
  private readonly voice = inject(KioskVoice);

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

  /** Page des services affichée (0 = première). */
  protected readonly page = signal(0);
  protected readonly layout = computed(() => serviceLayout(this.config()?.services.length ?? 0));
  protected readonly pageServices = computed(() => {
    const { perPage } = this.layout();
    return (this.config()?.services ?? []).slice(this.page() * perPage, (this.page() + 1) * perPage);
  });
  protected readonly iconSize = computed(() => ICON_SIZE[this.layout().density]);
  /** La voix parle français ; les autres langues attendent leurs voix natives (phase 3). */
  protected readonly speaks = computed(() => this.lang() === 'fr');

  protected readonly priorities = computed<TicketPriority[]>(() =>
    (this.config()?.priorities ?? []).filter((p) => SELF_SERVICE_PRIORITIES.includes(p)),
  );

  private readonly visit = viewChild(KioskVisitPanel);
  private readonly walkIn = viewChild(KioskWalkInPanel);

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
    this.voice.stop();
    this.page.set(0);
    this.step.set('language');
    this.service.set(null);
    this.priority.set('NORMAL');
    this.receipt.set(null);
    this.error.set(null);
  }

  protected chooseLanguage(l: Language): void {
    this.lang.set(l);
    this.page.set(0);
    this.step.set('service');
    this.replay();
  }

  /** « J'ai un rendez-vous » : QR code ou code de la carte reçue par e-mail (slide 8), en français. */
  protected openVisit(): void {
    this.lang.set('fr');
    this.step.set('visit');
  }

  /** « Je viens voir quelqu'un » : visiteur sans rendez-vous, la personne demandée est prévenue. */
  protected openWalkIn(): void {
    this.lang.set('fr');
    this.step.set('walkin');
  }

  protected chooseService(s: KioskService): void {
    this.service.set(s);
    if (this.priorities().length) {
      this.step.set('priority');
      this.replay();
    } else void this.take('NORMAL');
  }

  protected goToPage(delta: number): void {
    const next = this.page() + delta;
    if (next < 0 || next >= this.layout().pages) return;
    this.page.set(next);
    this.replay();
  }

  protected back(): void {
    if (this.step() === 'priority') {
      this.step.set('service');
      this.replay();
    } else if (this.step() === 'walkin' && this.walkIn()?.back()) {
      this.restartIdle();
    } else this.home();
  }

  /** Dit (ou redit) la consigne de l'écran affiché. */
  protected replay(): void {
    if (!this.speaks()) return;
    const step = this.step();
    if (step === 'visit') {
      this.visit()?.replay();
    } else if (step === 'walkin') {
      this.walkIn()?.replay();
    } else if (step === 'service') {
      const names = this.pageServices().map((s) => tr(s.name, this.lang()));
      this.voice.speak(servicesPhrase(names, this.layout().pages > 1));
    } else if (step === 'priority') {
      this.voice.speak(priorityPhrase(this.priorities().map((p) => PRIORITY_LABELS[p])));
    } else if (step === 'ticket') {
      const r = this.receipt();
      if (r) this.voice.speak(ticketPhrase(r, !this.printFailed()));
    }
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
      // Le visiteur a pu toucher « Terminé » pendant l'impression : on ne parle plus.
      if (this.step() === 'ticket' && this.receipt() === r) this.replay();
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
