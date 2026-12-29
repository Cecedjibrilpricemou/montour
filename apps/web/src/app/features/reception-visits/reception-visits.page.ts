import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  OnDestroy,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  arrivalGap,
  GUINEA_PHONE_ERROR,
  normalizeGuineaPhone,
  normalizePersonName,
  normalizeVisitCode,
  personNameError,
  RealtimeEvent,
  VISIT_CODE_LENGTH,
} from '@qms/shared';
import { Api } from '../../core/api';
import { apiMessage } from '../../core/api-message';
import { AuthStore } from '../../core/auth.store';
import { I18n } from '../../core/i18n';
import type { Agency, Visit, VisitHost } from '../../core/models';
import { gapText, ruleText } from '../../core/rule-text';
import { Realtime, type RealtimeConnection } from '../../core/realtime';
import { Toaster } from '../../core/toast';
import { TouchedFields } from '../../core/touched';
import { Icon } from '../../ui/icon';
import { PhoneField } from '../../ui/phone-field';
import { VISIT_STATUS_LABELS } from '../visitors/visitors.page';

/** Regroupe les rafales d'événements (plusieurs réponses à la suite). */
const DEBOUNCE_MS = 300;
/** Rafraîchissement de secours si un événement temps réel est perdu. */
const FALLBACK_REFRESH_MS = 30_000;

/**
 * Ordre des présents : d'abord ce que l'accueil doit faire tout de suite (transmettre un refus,
 * accompagner un visiteur reçu, appeler un hôte qui ne répond pas), puis ceux qui attendent la
 * réponse ; à égalité, arrivés d'abord.
 */
const PRESENT_ORDER: Partial<Record<Visit['status'], number>> = { REFUSED: 0, ACCEPTED: 1, ARRIVED: 3, WAITING: 4 };
const ESCALATED_RANK = 2;
/** Hôte relancé sans réponse : l'accueil doit l'appeler. */
const unanswered = (v: Visit) => !!v.escalatedAt && (v.status === 'ARRIVED' || v.status === 'WAITING');
const rank = (v: Visit) => (unanswered(v) ? ESCALATED_RANK : PRESENT_ORDER[v.status]!);

/** Visiteur présent : ce que l'accueil doit savoir et faire, selon la réponse de l'hôte. */
interface Present {
  v: Visit;
  tone: 'is-signal' | 'is-warn' | 'is-ok' | 'is-alert';
  instruction: string;
}

/**
 * Accueil des visiteurs (slides 7 et 8) : l'accueil enregistre l'arrivée par le code de la carte
 * (lecteur QR USB, qui « tape » le code puis Entrée, ou saisie), annonce un visiteur sans
 * rendez-vous à la personne demandée, suit les réponses en direct et note le départ.
 */
@Component({
  selector: 'app-reception-visits',
  imports: [Icon, PhoneField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './reception-visits.page.html',
  styleUrl: './reception-visits.page.scss',
})
export class ReceptionVisitsPage implements OnInit, OnDestroy {
  private readonly api = inject(Api);
  private readonly auth = inject(AuthStore);
  private readonly toast = inject(Toaster);
  private readonly realtime = inject(Realtime);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly codeInput = viewChild<ElementRef<HTMLInputElement>>('codeInput');

  private readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;

  protected readonly statusLabels = VISIT_STATUS_LABELS;
  protected readonly hm = (iso: string) => this.i18n.date(iso, { hour: '2-digit', minute: '2-digit' });
  protected readonly codeLength = VISIT_CODE_LENGTH;

  protected readonly agencies = signal<Pick<Agency, 'id' | 'name'>[]>([]);
  protected readonly agencyId = signal<string | null>(null);
  protected readonly agency = computed(() => this.agencies().find((a) => a.id === this.agencyId()) ?? null);
  /** Administrateur du client (toutes les agences) : il choisit l'agence. */
  protected readonly clientLevel = computed(() => !this.auth.user()?.agencyId);

  protected readonly visits = signal<Visit[] | null>(null);
  protected readonly loadError = signal<string | null>(null);
  protected readonly busy = signal<string | null>(null);

  protected readonly present = computed<Present[]>(() =>
    (this.visits() ?? [])
      .filter((v) => v.status in PRESENT_ORDER)
      .sort((a, b) => rank(a) - rank(b) || (a.arrivedAt ?? '').localeCompare(b.arrivedAt ?? ''))
      .map((v) => this.describe(v)),
  );
  protected readonly expected = computed(() => (this.visits() ?? []).filter((v) => v.status === 'EXPECTED'));
  protected readonly done = computed(() => (this.visits() ?? []).filter((v) => v.status === 'LEFT' || v.status === 'CANCELLED'));

  // Arrivée par le code de la carte
  protected readonly code = signal('');
  protected readonly codeReady = computed(() => normalizeVisitCode(this.code()).length === VISIT_CODE_LENGTH);
  protected readonly codeError = signal<string | null>(null);
  protected readonly checkingIn = signal(false);

  // Visiteur sans rendez-vous
  protected readonly walkIn = signal(false);
  protected readonly hosts = signal<VisitHost[] | null>(null);
  protected readonly form = {
    host: signal(''),
    name: signal(''),
    phone: signal(''),
    purpose: signal(''),
  };
  protected readonly touched = new TouchedFields();
  protected readonly nameError = computed(() => (this.touched.has('name') ? ruleText(this.i18n.lang(), personNameError(this.form.name())) : null));
  protected readonly phoneError = computed(() =>
    this.touched.has('phone') && !normalizeGuineaPhone(this.form.phone()) ? ruleText(this.i18n.lang(), GUINEA_PHONE_ERROR) : null,
  );
  protected readonly walkInReady = computed(() => {
    const f = this.form;
    return !!f.host() && personNameError(f.name()) === null && !!normalizeGuineaPhone(f.phone()) && f.purpose().trim().length >= 2;
  });
  protected readonly sendingWalkIn = signal(false);

  private conn?: RealtimeConnection;
  private pending?: ReturnType<typeof setTimeout>;
  private interval?: ReturnType<typeof setInterval>;

  constructor() {
    afterNextRender(() => this.focusCode());
  }

  async ngOnInit(): Promise<void> {
    try {
      const list = await this.api.agencies();
      this.agencies.set(list);
      const mine = this.auth.user()?.agencyId;
      this.agencyId.set(list.find((a) => a.id === mine)?.id ?? list[0]?.id ?? null);
    } catch (e) {
      this.loadError.set(apiMessage(e));
      return;
    }
    if (!this.agencyId()) {
      this.loadError.set(this.t('reception.noAgency'));
      return;
    }
    await this.load();
    this.listen();
    this.interval = setInterval(() => void this.load(), FALLBACK_REFRESH_MS);
  }

  ngOnDestroy(): void {
    clearTimeout(this.pending);
    clearInterval(this.interval);
  }

  protected async load(): Promise<void> {
    const id = this.agencyId();
    if (!id) return;
    try {
      const list = await this.api.agencyVisits(id);
      if (id !== this.agencyId()) return;
      this.announceUnanswered(this.visits(), list);
      this.visits.set(list);
      this.loadError.set(null);
    } catch (e) {
      this.loadError.set(apiMessage(e));
    }
  }

  /**
   * Un hôte vient d'être signalé sans réponse (relance du serveur) : message à l'accueil. Pas au
   * premier chargement, ni pour un visiteur déjà signalé : le badge suffit alors.
   */
  private announceUnanswered(before: Visit[] | null, after: Visit[]): void {
    if (!before) return;
    const known = new Set(before.filter(unanswered).map((v) => v.id));
    for (const v of after.filter(unanswered)) {
      if (known.has(v.id)) continue;
      this.toast.warning(
        this.t('reception.toast.noAnswer', { host: v.hostName }),
        this.t('reception.toast.noAnswerText', { host: v.hostName, visitor: v.visitorName }),
      );
    }
  }

  private listen(): void {
    if (!this.auth.isLoggedIn()) return;
    const conn = (this.conn = this.realtime.connect({ staff: true }, this.destroyRef));
    let first = true;
    conn.onConnect(() => {
      this.watch();
      if (!first) void this.load();
      first = false;
    });
    conn
      .on<{ visitId: string; status: string }>(RealtimeEvent.VISIT_UPDATED)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        clearTimeout(this.pending);
        this.pending = setTimeout(() => void this.load(), DEBOUNCE_MS);
      });
  }

  /** Demande au serveur les événements de l'agence suivie (utile à l'administrateur du client). */
  private watch(): void {
    const id = this.agencyId();
    if (id) this.conn?.emit('agency.watch', { agencyId: id });
  }

  protected selectAgency(id: string): void {
    if (id === this.agencyId()) return;
    this.agencyId.set(id);
    this.visits.set(null);
    this.hosts.set(null);
    this.closeWalkIn();
    this.watch();
    void this.load();
  }

  // ── Arrivée ────────────────────────────────────────────────────────

  protected setCode(raw: string): void {
    this.code.set(raw);
    this.codeError.set(null);
  }

  protected async checkIn(): Promise<void> {
    const id = this.agencyId();
    const code = normalizeVisitCode(this.code());
    if (!id || code.length !== VISIT_CODE_LENGTH || this.checkingIn()) return;
    this.checkingIn.set(true);
    try {
      const v = await this.api.deskCheckIn(id, code);
      this.toast.success(
        this.t('reception.toast.checkedIn'),
        this.t('reception.toast.checkedInText', { host: v.hostName, ofVisitor: this.of(v.visitorName) }),
      );
      this.code.set('');
      void this.load();
    } catch (e) {
      // Raison écrite pour l'accueil (autre jour, déjà utilisé, code inconnu) : sous le champ.
      this.codeError.set(apiMessage(e));
    } finally {
      this.checkingIn.set(false);
      this.focusCode();
    }
  }

  private focusCode(): void {
    afterNextRender(() => this.codeInput()?.nativeElement.focus(), { injector: this.injector });
  }

  // ── Sans rendez-vous ───────────────────────────────────────────────

  protected async openWalkIn(): Promise<void> {
    this.walkIn.set(true);
    // Une autre tâche commence : l'ancien code refusé n'a plus lieu d'être affiché.
    this.setCode('');
    afterNextRender(() => document.getElementById('w-host')?.focus(), { injector: this.injector });
    const id = this.agencyId();
    if (!id || this.hosts()) return;
    try {
      this.hosts.set(await this.api.deskHosts(id));
    } catch (e) {
      this.toast.failure(this.t('reception.toast.noHosts'), e);
    }
  }

  protected closeWalkIn(): void {
    this.walkIn.set(false);
    for (const s of Object.values(this.form)) s.set('');
    this.touched.reset();
  }

  protected async sendWalkIn(): Promise<void> {
    const id = this.agencyId();
    if (!id || !this.walkInReady() || this.sendingWalkIn()) return;
    const f = this.form;
    this.sendingWalkIn.set(true);
    try {
      const v = await this.api.deskWalkIn(id, {
        hostUserId: f.host(),
        visitorName: normalizePersonName(f.name()),
        visitorPhone: normalizeGuineaPhone(f.phone()) ?? '',
        purpose: f.purpose().trim(),
      });
      this.toast.success(this.t('reception.toast.sent'), this.t('reception.toast.sentText', { host: v.hostName }));
      this.closeWalkIn();
      void this.load();
    } catch (e) {
      this.toast.failure(this.t('reception.toast.notSent'), e);
    } finally {
      this.sendingWalkIn.set(false);
    }
  }

  // ── Départ ─────────────────────────────────────────────────────────

  protected async left(v: Visit): Promise<void> {
    if (this.busy()) return;
    this.busy.set(v.id);
    try {
      await this.api.visitLeft(v.id);
      this.toast.success(this.t('reception.toast.left'), this.t('reception.toast.leftText', { visitor: v.visitorName }));
    } catch (e) {
      this.toast.failure(this.t('reception.toast.notLeft'), e);
    } finally {
      this.busy.set(null);
    }
    await this.load();
  }

  // ── Affichage ──────────────────────────────────────────────────────

  private describe(v: Visit): Present {
    const p = this.describeAnswer(v);
    // Hôte relancé sans réponse : bordure d'alerte, l'accueil l'appelle (badge sous le nom).
    return unanswered(v) ? { ...p, tone: 'is-alert' } : p;
  }

  private describeAnswer(v: Visit): Present {
    const host = v.hostName;
    switch (v.status) {
      case 'WAITING':
        return {
          v,
          tone: 'is-warn',
          instruction: v.waitUntil ? this.t('reception.wait.until', { host, time: this.hm(v.waitUntil) }) : this.t('reception.wait', { host }),
        };
      case 'ACCEPTED':
        return { v, tone: 'is-ok', instruction: this.t('reception.accepted', { host, visitor: v.visitorName }) };
      case 'REFUSED':
        return {
          v,
          tone: 'is-alert',
          instruction: v.answerComment
            ? this.t('reception.refusedReason', { host, visitor: v.visitorName, reason: v.answerComment })
            : this.t('reception.refused', { host, visitor: v.visitorName }),
        };
      default:
        return { v, tone: 'is-signal', instruction: this.t('reception.pending', { ofHost: this.of(host) }) };
    }
  }

  /** « Arrivé(e) à 10:02, prévu à 12:00 » ; sans rendez-vous, l'heure d'arrivée seule. */
  protected arrival(v: Visit): string {
    if (!v.arrivedAt) return '';
    const time = this.hm(v.arrivedAt);
    return v.kind === 'INVITED' && v.scheduledAt
      ? this.t('visitors.arrivedScheduled', { time, scheduled: this.hm(v.scheduledAt) })
      : this.t('visitors.arrived', { time });
  }

  protected gap(v: Visit): { text: string; tone: string } | null {
    if (v.kind !== 'INVITED' || !v.scheduledAt || !v.arrivedAt) return null;
    const gap = arrivalGap(new Date(v.scheduledAt), new Date(v.arrivedAt));
    return { text: gapText(this.i18n.lang(), gap), tone: gap === 'à l’heure' ? 'is-ok' : 'is-warn' };
  }

  /** « de Moussa », « d’Alpha » devant une voyelle ; le nom seul en anglais. */
  private of(name: string): string {
    if (this.i18n.lang() !== 'fr') return name;
    return /^[aeiouyàâéèêîôû]/i.test(name) ? `d’${name}` : `de ${name}`;
  }

  protected val(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }
}


