import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { canApply, RealtimeEvent, TicketAction, type RejectOutcome, type TicketPriority } from '@qms/shared';
import { Api } from '../../core/api';
import { Announcer } from '../../core/announcer';
import { Toaster } from '../../core/toast';
import { apiMessage, AuthStore } from '../../core/auth.store';
import { I18n, type I18nKey } from '../../core/i18n';
import type { AgentDesk, Counter, RejectReason, ServiceAdmin, Ticket } from '../../core/models';
import { Realtime } from '../../core/realtime';
import { ShellState } from '../../core/shell-state';
import { Flaps } from '../../ui/flaps';
import { Icon } from '../../ui/icon';

/** Nombre d'appels maximum avant « Absent » (règle commune aux trois modèles de secteur). */
export const MAX_CALLS = 3;
/** Durée d'une proposition, fixée par le serveur (OFFER_TIMEOUT). */
const OFFER_SECONDS = 30;
/** Au-delà, la file d'un service est signalée comme en retard. */
const LATE_MINUTES = 10;

const minutesSince = (iso: string, now: number) => Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

/**
 * Poste agent : choisir son guichet, recevoir « Une personne vous attend »,
 * accepter ou rejeter (commentaire obligatoire), appeler, rappeler, servir, terminer, transférer.
 * À côté : la file de ses services, les prochains, sa journée. En français ou en anglais.
 * L'état fait foi côté serveur : chaque réponse et chaque événement remplace l'état local.
 */
@Component({
  selector: 'app-agent',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, Flaps],
  host: { '(document:keydown)': 'onKey($event)' },
  templateUrl: './agent.page.html',
  styleUrl: './agent.page.scss',
})
export class AgentPage implements OnInit, OnDestroy {
  private readonly api = inject(Api);
  private readonly toast = inject(Toaster);
  private readonly auth = inject(AuthStore);
  private readonly realtime = inject(Realtime);
  private readonly announcer = inject(Announcer);
  private readonly destroyRef = inject(DestroyRef);
  private readonly shell = inject(ShellState);
  private readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;
  protected readonly tn = this.i18n.tn;

  protected readonly user = this.auth.user;
  private readonly me = computed(() => this.user()?.id ?? '');
  private readonly agencyId = computed(() => this.user()?.agencyId ?? '');

  protected readonly counters = signal<Counter[]>([]);
  protected readonly services = signal<ServiceAdmin[]>([]);
  protected readonly reasons = signal<RejectReason[]>([]);
  protected readonly ticket = signal<Ticket | null>(null);
  protected readonly desk = signal<AgentDesk | null>(null);
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly connected = signal(true);
  private readonly now = signal(Date.now());

  /** Guichet tenu par l'agent connecté (ouvert ou en pause). */
  protected readonly counter = computed(
    () => this.counters().find((c) => c.currentAgentId === this.me() && c.status !== 'CLOSED') ?? null,
  );
  protected readonly freeCounters = computed(() => this.counters().filter((c) => !c.currentAgentId));
  protected readonly activeServices = computed(() => this.services().filter((s) => s.active));

  protected readonly status = computed(() => this.ticket()?.status ?? null);
  /** Un client est appelé ou au guichet : on ne quitte pas le poste. */
  protected readonly engaged = computed(() => this.status() === 'CALLED' || this.status() === 'SERVING');
  protected readonly secondsLeft = computed(() => {
    const t = this.ticket();
    if (t?.status !== 'OFFERED' || !t.offerExpiresAt) return 0;
    return Math.max(0, Math.ceil((Date.parse(t.offerExpiresAt) - this.now()) / 1000));
  });
  protected readonly offerShare = computed(() => Math.min(1, this.secondsLeft() / OFFER_SECONDS));
  protected readonly canRecall = computed(() => {
    const t = this.ticket();
    return !!t && canApply(t.status, TicketAction.RECALL) && t.callCount < MAX_CALLS;
  });

  /** Chrono du client en cours : depuis son arrivée au guichet, ou depuis l'appel. */
  protected readonly clock = computed(() => {
    const t = this.ticket();
    if (t?.status === 'SERVING' && t.servingAt) return { label: this.t('agent.timer.serving'), value: clock(this.now() - Date.parse(t.servingAt)) };
    if (t?.status === 'CALLED' && t.calledAt) return { label: this.t('agent.timer.called'), value: clock(this.now() - Date.parse(t.calledAt)) };
    return null;
  });
  /** Minutes passées en file avant l'appel (jusqu'à maintenant si pas encore appelé). */
  protected readonly waited = computed(() => {
    const t = this.ticket();
    if (!t) return 0;
    return minutesSince(t.createdAt, t.calledAt ? Date.parse(t.calledAt) : this.now());
  });

  /** Parcours du ticket : pris, appelé, au guichet, terminé ; l'étape en cours est mise en avant. */
  protected readonly path = computed(() => {
    const t = this.ticket();
    if (!t) return [];
    const current = t.status === 'SERVING' ? 2 : 1;
    const steps: { label: string; at: string | null }[] = [
      { label: this.t('agent.path.taken'), at: t.createdAt },
      { label: this.t('agent.path.called'), at: t.calledAt },
      { label: this.t('agent.path.serving'), at: t.servingAt },
      { label: this.t('agent.path.done'), at: null },
    ];
    return steps.map((s, i) => ({ label: s.label, time: s.at ? this.time(s.at) : '\u00a0', done: i < current, on: i === current }));
  });
  /** Part du rail déjà parcourue (de la première à l'étape en cours). */
  protected readonly pathShare = computed(() => (this.status() === 'SERVING' ? 2 : 1) / 3);

  protected readonly queue = computed(() =>
    (this.desk()?.queue ?? []).map((q) => {
      const minutes = q.oldestAt ? minutesSince(q.oldestAt, this.now()) : 0;
      return {
        ...q,
        name: this.serviceName(q.serviceId),
        help: q.waiting ? this.t('agent.queue.longest', { n: minutes }) : this.t('agent.queue.nobody'),
        late: q.waiting > 0 && minutes >= LATE_MINUTES,
      };
    }),
  );
  protected readonly queueTotal = computed(() => this.queue().reduce((n, q) => n + q.waiting, 0));
  protected readonly next = computed(() =>
    (this.desk()?.next ?? []).map((n) => ({
      ...n,
      service: this.serviceName(n.serviceId),
      tag: n.priority === 'NORMAL' ? null : this.priorityLabel(n.priority),
      minutes: minutesSince(n.createdAt, this.now()),
    })),
  );

  // Formulaire de rejet
  protected readonly rejecting = signal(false);
  protected readonly reasonId = signal('');
  protected readonly comment = signal('');
  protected readonly outcome = signal<RejectOutcome>('REQUEUE');
  protected readonly target = signal('');
  protected readonly transferTargets = computed(() =>
    this.activeServices().filter((s) => s.id !== this.ticket()?.serviceId),
  );
  protected readonly rejectValid = computed(
    () => this.comment().trim().length >= 2 && (this.outcome() !== 'TRANSFER' || !!this.target()),
  );

  // Transfert pendant le service
  protected readonly transferring = signal(false);
  // Mise en attente (absent après 3 appels, opération à valider…)
  protected readonly holding = signal(false);
  protected readonly holdComment = signal('');
  /** Un formulaire est ouvert : les raccourcis clavier sont suspendus. */
  private readonly formOpen = computed(() => this.rejecting() || this.transferring() || this.holding());

  protected readonly maxCalls = MAX_CALLS;
  protected readonly outcomes: RejectOutcome[] = ['REQUEUE', 'TRANSFER', 'CANCEL'];

  private ticker?: ReturnType<typeof setInterval>;
  private deskTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    // Déconnexion depuis le menu : impossible pendant un client ; sinon le guichet est fermé.
    effect(() => {
      const c = this.counter();
      this.shell.setLogoutPolicy({
        blocked: this.engaged() ? this.t('agent.logout.blocked') : null,
        note: c ? this.t('agent.logout.note', { label: c.label }) : null,
        before: this.closeMine,
      });
    });
  }

  ngOnInit(): void {
    const agencyId = this.agencyId();
    if (!agencyId) {
      this.loading.set(false);
      this.error.set(this.t('agent.noAgency'));
      return;
    }
    void this.load(agencyId);

    if (this.auth.isLoggedIn()) {
      const conn = this.realtime.connect({ staff: true }, this.destroyRef);
      let first = true;
      conn.onConnect(() => {
        this.connected.set(true);
        if (!first) {
          void this.refresh();
          this.toast.success(this.t('agent.reconnected'), this.t('agent.reconnectedText'));
        }
        first = false;
      });
      conn
        .on<Ticket>(RealtimeEvent.TICKET_OFFERED)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((t) => {
          this.apply(t);
          if (this.ticket()?.id === t.id) this.announcer.alert();
        });
      conn
        .on<Ticket>(RealtimeEvent.TICKET_UPDATED)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((t) => {
          if (t.id === this.ticket()?.id) this.apply(t);
        });
      // La file bouge (ticket pris, servi ailleurs…) : le panneau est relu, une fois par rafale.
      conn
        .on<unknown>(RealtimeEvent.QUEUE_CHANGED)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(() => this.scheduleDesk());
      conn
        .on<void>('disconnect')
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(() => this.connected.set(false));
    }
    this.ticker = setInterval(() => this.now.set(Date.now()), 1000);
  }

  ngOnDestroy(): void {
    clearInterval(this.ticker);
    clearTimeout(this.deskTimer);
    this.shell.clearLogoutPolicy();
  }

  private async load(agencyId: string): Promise<void> {
    try {
      const [counters, reasons, services, current, desk] = await Promise.all([
        this.api.counters(agencyId),
        this.api.rejectReasons(agencyId),
        this.api.services(agencyId),
        this.api.currentTicket(),
        this.api.agentDesk(),
      ]);
      this.counters.set(counters);
      this.reasons.set(reasons);
      this.services.set(services);
      this.desk.set(desk);
      this.apply(current);
    } catch (e) {
      this.error.set(apiMessage(e));
    } finally {
      this.loading.set(false);
    }
  }

  /** Après une reconnexion ou un conflit : l'état du serveur remplace l'état local. */
  private async refresh(): Promise<void> {
    try {
      const [counters, current] = await Promise.all([this.api.counters(this.agencyId()), this.api.currentTicket()]);
      this.counters.set(counters);
      this.apply(current);
      await this.loadDesk();
    } catch {
      /* hors ligne : l'indicateur le signale déjà */
    }
  }

  private async loadDesk(): Promise<void> {
    try {
      this.desk.set(await this.api.agentDesk());
    } catch {
      /* le panneau garde son dernier état */
    }
  }

  private scheduleDesk(): void {
    clearTimeout(this.deskTimer);
    this.deskTimer = setTimeout(() => void this.loadDesk(), 500);
  }

  /** Ne garde que le ticket qui concerne l'agent : proposé à lui, appelé ou servi par lui. */
  private apply(t: Ticket | null): void {
    const me = this.me();
    const mine =
      !!t &&
      ((t.status === 'OFFERED' && t.offeredToUserId === me) ||
        ((t.status === 'CALLED' || t.status === 'SERVING') && t.agentId === me));
    const previous = this.ticket()?.id;
    this.ticket.set(mine ? t : null);
    this.now.set(Date.now());
    if (!mine || t.id !== previous || t.status !== 'OFFERED') this.resetReject();
    if (!mine || t.status !== 'SERVING') this.transferring.set(false);
    if (!mine || t.id !== previous || (t.status !== 'CALLED' && t.status !== 'SERVING')) this.holding.set(false);
  }

  private resetReject(): void {
    this.rejecting.set(false);
    this.reasonId.set('');
    this.comment.set('');
    this.outcome.set('REQUEUE');
    this.target.set('');
  }

  private replaceCounter(c: Counter): void {
    this.counters.update((list) => list.map((x) => (x.id === c.id ? { ...x, ...c } : x)));
  }

  /**
   * Exécute une action ; en cas de refus du serveur, une notification dit ce qui n'a pas été fait
   * et pourquoi, puis l'état du serveur est relu. Après une réussite, le panneau de la file est relu.
   */
  private async run<T>(failure: string, action: () => Promise<T>, then: (r: T) => void): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      then(await action());
      void this.loadDesk();
    } catch (e) {
      this.toast.failure(failure, e);
      await this.refresh();
    } finally {
      this.busy.set(false);
    }
  }

  /** Nom du service dans la langue de l'interface (le français s'il n'est pas traduit). */
  protected serviceName(id: string | undefined): string {
    const s = this.services().find((x) => x.id === id);
    if (!s) return '';
    const lang = this.i18n.lang();
    return (lang !== 'fr' && s.name[lang]) || s.name.fr;
  }

  protected service(id: string): ServiceAdmin | undefined {
    return this.services().find((s) => s.id === id);
  }

  protected priorityLabel(p: TicketPriority): string {
    return this.t(`priority.${p}` as I18nKey);
  }

  protected ticketLanguage(t: Ticket): string {
    return this.t(t.language === 'en' ? 'agent.ticketLanguage.en' : 'agent.ticketLanguage.fr');
  }

  protected time(iso: string): string {
    return this.i18n.date(iso, { hour: '2-digit', minute: '2-digit' });
  }

  protected servicePrefixes(c: Counter): string {
    return this.services()
      .filter((s) => c.serviceIds.includes(s.id))
      .map((s) => s.prefix)
      .join(' ');
  }

  protected val(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }

  /** Raccourcis : Entrée pour l'action principale, R rappeler, T transférer, A absent. */
  protected onKey(e: KeyboardEvent): void {
    if (e.ctrlKey || e.altKey || e.metaKey || e.repeat || this.busy() || this.formOpen()) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest?.('input, textarea, select, button, a, [contenteditable]')) return;
    const status = this.status();
    const key = e.key.toLowerCase();
    let action: (() => unknown) | null = null;
    if (key === 'enter') action = status === 'OFFERED' ? this.accept : status === 'CALLED' ? this.start : status === 'SERVING' ? this.finish : null;
    else if (key === 'r' && status === 'CALLED' && this.canRecall()) action = this.recall;
    else if (key === 'a' && status === 'CALLED') action = this.noShow;
    else if (key === 't' && status === 'SERVING' && this.transferTargets().length) action = () => this.startTransfer();
    if (!action) return;
    e.preventDefault();
    action();
  }

  // Guichet
  protected openCounter = (c: Counter) =>
    this.run(this.t('agent.toast.openFailed', { label: c.label }), () => this.api.openCounter(c.id), (r) => {
      this.replaceCounter(r);
      this.toast.success(this.t('agent.toast.opened', { label: r.label }), this.t('agent.toast.openedText'));
    });
  protected pause = () =>
    this.run(this.t('agent.toast.pauseFailed'), () => this.api.pauseCounter(this.counter()!.id), (r) => {
      this.replaceCounter(r);
      this.toast.info(this.t('agent.toast.paused', { label: r.label }), this.t('agent.toast.pausedText'));
    });
  protected resume = () =>
    this.run(this.t('agent.toast.resumeFailed'), () => this.api.openCounter(this.counter()!.id), (r) => {
      this.replaceCounter(r);
      this.toast.success(this.t('agent.toast.resumed', { label: r.label }), this.t('agent.toast.resumedText'));
    });
  protected closeCounter = () =>
    this.run(
      this.t('agent.toast.closeFailed'),
      () => this.api.closeCounter(this.counter()!.id),
      (r) => {
        this.replaceCounter(r);
        this.ticket.set(null);
        this.toast.success(this.t('agent.toast.closed', { label: r.label }), this.t('agent.toast.closedText'));
      },
    );

  // Ticket
  /** Action sur le ticket en cours ; `done` reçoit le numéro pour la notification de réussite. */
  private act = (failure: I18nKey, fn: (id: string) => Promise<Ticket>, done?: (number: string) => void) => {
    const { id, number } = this.ticket()!;
    return this.run(this.t('agent.toast.failed', { number, action: this.t(failure) }), () => fn(id), (t) => {
      // Le client suivant a pu être proposé (temps réel) avant cette réponse : on ne l'efface pas.
      if (this.ticket()?.id === id) this.apply(t);
      done?.(number);
    });
  };
  protected accept = () => this.act('agent.fail.accept', this.api.accept);
  protected recall = () =>
    this.act('agent.fail.recall', this.api.recall, (number) =>
      this.toast.info(this.t('agent.done.recall', { number }), this.t('agent.done.recallText')),
    );
  protected start = () => this.act('agent.fail.start', this.api.start);
  protected finish = () =>
    this.act('agent.fail.finish', this.api.close, (number) =>
      this.toast.success(this.t('agent.done.finish', { number }), this.t('agent.done.nextText')),
    );
  protected noShow = () =>
    this.act('agent.fail.noShow', this.api.noShow, (number) =>
      this.toast.info(this.t('agent.done.noShow', { number }), this.t('agent.done.nextText')),
    );
  protected transfer = () => {
    const service = this.serviceName(this.target());
    return this.act('agent.fail.transfer', (id) => this.api.transfer(id, this.target()), (number) =>
      this.toast.success(this.t('agent.done.transfer', { number, service }), this.t('agent.done.transferText')),
    );
  };

  protected startHold(): void {
    this.holdComment.set('');
    this.transferring.set(false);
    this.holding.set(true);
  }

  protected hold = () =>
    this.act('agent.fail.hold', (id) => this.api.hold(id, this.holdComment().trim() || undefined), (number) =>
      this.toast.success(this.t('agent.done.hold', { number }), this.t('agent.done.holdText')),
    );

  protected startTransfer(): void {
    this.target.set('');
    this.transferring.set(true);
  }

  protected confirmReject(): Promise<void> {
    const body: { comment: string; reasonId?: string; outcome: RejectOutcome; targetServiceId?: string } = {
      comment: this.comment().trim(),
      outcome: this.outcome(),
    };
    if (this.reasonId()) body.reasonId = this.reasonId();
    if (body.outcome === 'TRANSFER') body.targetServiceId = this.target();
    const service = this.serviceName(this.target());
    const done: Record<RejectOutcome, [I18nKey, I18nKey]> = {
      REQUEUE: ['agent.done.REQUEUE', 'agent.done.REQUEUEText'],
      TRANSFER: ['agent.done.TRANSFER', 'agent.done.transferText'],
      CANCEL: ['agent.done.CANCEL', 'agent.done.CANCELText'],
    };
    const [title, text] = done[body.outcome];
    return this.act('agent.fail.reject', (id) => this.api.reject(id, body), (number) =>
      this.toast.success(this.t(title, { number, service }), this.t(text)),
    );
  }

  /** Avant la déconnexion : le guichet tenu est fermé (sinon le chef d'agence le fermera). */
  protected readonly closeMine = async (): Promise<void> => {
    const c = this.counter();
    if (c) await this.api.closeCounter(c.id);
  };

  /** Couleur de ligne d'un service, d'après sa lettre. */
  protected lineColor(prefix: string): string | null {
    return this.services().find((s) => s.prefix === prefix)?.color ?? null;
  }
}
