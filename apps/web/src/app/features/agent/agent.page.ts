import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { canApply, RealtimeEvent, TicketAction, type RejectOutcome } from '@qms/shared';
import { Api } from '../../core/api';
import { Announcer } from '../../core/announcer';
import { Toaster } from '../../core/toast';
import { apiMessage, AuthStore } from '../../core/auth.store';
import { PRIORITY_LABELS } from '../../core/labels';
import type { Counter, RejectReason, ServiceAdmin, Ticket } from '../../core/models';
import { Realtime } from '../../core/realtime';
import { ShellState } from '../../core/shell-state';
import { Icon } from '../../ui/icon';

/** Nombre d'appels maximum avant « Absent » (règle commune aux trois modèles de secteur). */
export const MAX_CALLS = 3;
/** Durée d'une proposition, fixée par le serveur (OFFER_TIMEOUT). */
const OFFER_SECONDS = 30;

/**
 * Poste agent (slides 3 et 6) : choisir son guichet, recevoir « Une personne vous attend »,
 * accepter ou rejeter (commentaire obligatoire), appeler, rappeler, servir, terminer, transférer.
 * L'état fait foi côté serveur : chaque réponse et chaque événement remplace l'état local.
 */
@Component({
  selector: 'app-agent',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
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

  protected readonly user = this.auth.user;
  private readonly me = computed(() => this.user()?.id ?? '');
  private readonly agencyId = computed(() => this.user()?.agencyId ?? '');

  protected readonly counters = signal<Counter[]>([]);
  protected readonly services = signal<ServiceAdmin[]>([]);
  protected readonly reasons = signal<RejectReason[]>([]);
  protected readonly ticket = signal<Ticket | null>(null);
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

  protected readonly maxCalls = MAX_CALLS;
  protected readonly priorityLabels = PRIORITY_LABELS;
  protected readonly outcomes: { value: RejectOutcome; label: string }[] = [
    { value: 'REQUEUE', label: 'Remettre en file' },
    { value: 'TRANSFER', label: 'Envoyer vers un autre service' },
    { value: 'CANCEL', label: 'Annuler le ticket' },
  ];

  private timer?: ReturnType<typeof setInterval>;

  constructor() {
    // Déconnexion depuis le menu : impossible pendant un client ; sinon le guichet est fermé.
    effect(() => {
      const c = this.counter();
      this.shell.setLogoutPolicy({
        blocked: this.engaged() ? 'Un client est appelé ou au guichet : terminez, mettez en attente ou transférez d’abord.' : null,
        note: c ? `Votre guichet (${c.label}) sera fermé.` : null,
        before: this.closeMine,
      });
    });
  }

  ngOnInit(): void {
    const agencyId = this.agencyId();
    if (!agencyId) {
      this.loading.set(false);
      this.error.set('Votre compte n’est rattaché à aucune agence. Demandez à l’administrateur de vous y affecter.');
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
          this.toast.success('Connexion rétablie', 'Votre poste est de nouveau à jour.');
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
      conn
        .on<void>('disconnect')
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(() => this.connected.set(false));
    }
    this.timer = setInterval(() => this.now.set(Date.now()), 1000);
  }

  ngOnDestroy(): void {
    clearInterval(this.timer);
    this.shell.clearLogoutPolicy();
  }

  private async load(agencyId: string): Promise<void> {
    try {
      const [counters, reasons, services, current] = await Promise.all([
        this.api.counters(agencyId),
        this.api.rejectReasons(agencyId),
        this.api.services(agencyId),
        this.api.currentTicket(),
      ]);
      this.counters.set(counters);
      this.reasons.set(reasons);
      this.services.set(services);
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
    } catch {
      /* hors ligne : l'indicateur le signale déjà */
    }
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
   * et pourquoi, puis l'état du serveur est relu.
   */
  private async run<T>(failure: string, action: () => Promise<T>, then: (r: T) => void): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      then(await action());
    } catch (e) {
      this.toast.failure(failure, e);
      await this.refresh();
    } finally {
      this.busy.set(false);
    }
  }

  protected serviceName(id: string | undefined): string {
    return this.services().find((s) => s.id === id)?.name.fr ?? '';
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

  // Guichet
  protected openCounter = (c: Counter) =>
    this.run(`${c.label} non ouvert`, () => this.api.openCounter(c.id), (r) => {
      this.replaceCounter(r);
      this.toast.success(`${r.label} ouvert`, 'Les clients de vos services vont vous être proposés.');
    });
  protected pause = () =>
    this.run('Pause non prise', () => this.api.pauseCounter(this.counter()!.id), (r) => {
      this.replaceCounter(r);
      this.toast.info(`${r.label} en pause`, 'Aucun client ne vous est proposé jusqu’à la reprise.');
    });
  protected resume = () =>
    this.run('Reprise impossible', () => this.api.openCounter(this.counter()!.id), (r) => {
      this.replaceCounter(r);
      this.toast.success(`${r.label} rouvert`, 'Les clients vont de nouveau vous être proposés.');
    });
  protected closeCounter = () =>
    this.run(
      'Guichet non fermé',
      () => this.api.closeCounter(this.counter()!.id),
      (r) => {
        this.replaceCounter(r);
        this.ticket.set(null);
        this.toast.success(`${r.label} fermé`, 'Plus aucun client ne vous est proposé.');
      },
    );

  // Ticket
  /** Action sur le ticket en cours ; `done` reçoit le numéro pour la notification de réussite. */
  private act = (failure: string, fn: (id: string) => Promise<Ticket>, done?: (number: string) => void) => {
    const { id, number } = this.ticket()!;
    return this.run(`${number} : ${failure}`, () => fn(id), (t) => {
      // Le client suivant a pu être proposé (temps réel) avant cette réponse : on ne l'efface pas.
      if (this.ticket()?.id === id) this.apply(t);
      done?.(number);
    });
  };
  protected accept = () => this.act('client non accepté', this.api.accept);
  protected recall = () =>
    this.act('rappel impossible', this.api.recall, (n) => this.toast.info(`${n} rappelé`, 'Le numéro est de nouveau annoncé sur les écrans.'));
  protected start = () => this.act('service non commencé', this.api.start);
  protected finish = () =>
    this.act('service non terminé', this.api.close, (n) =>
      this.toast.success(`${n} terminé`, 'Le client suivant vous sera proposé dès qu’il y en a un.'),
    );
  protected noShow = () =>
    this.act('absence non enregistrée', this.api.noShow, (n) =>
      this.toast.info(`${n} marqué absent`, 'Le client suivant vous sera proposé dès qu’il y en a un.'),
    );
  protected transfer = () => {
    const to = this.serviceName(this.target());
    return this.act('transfert non fait', (id) => this.api.transfer(id, this.target()), (n) =>
      this.toast.success(`${n} transféré vers « ${to} »`, 'Le client attend maintenant dans cette file.'),
    );
  };

  protected startHold(): void {
    this.holdComment.set('');
    this.transferring.set(false);
    this.holding.set(true);
  }

  protected hold = () =>
    this.act('mise en attente impossible', (id) => this.api.hold(id, this.holdComment().trim() || undefined), (n) =>
      this.toast.success(`${n} mis en attente`, 'Le client garde sa place ; l’accueil ou le chef d’agence le remettra en file.'),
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
    const to = this.serviceName(this.target());
    const done: Record<RejectOutcome, [string, string]> = {
      REQUEUE: ['rejeté et remis en file', 'Il sera proposé à un autre agent.'],
      TRANSFER: [`rejeté et envoyé vers « ${to} »`, 'Le client attend maintenant dans cette file.'],
      CANCEL: ['rejeté et annulé', 'Le client devra reprendre un ticket.'],
    };
    const [title, text] = done[body.outcome];
    return this.act('rejet non enregistré', (id) => this.api.reject(id, body), (n) => this.toast.success(`${n} ${title}`, text));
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
