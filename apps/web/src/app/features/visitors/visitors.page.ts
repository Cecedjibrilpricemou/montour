import { afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, ElementRef, inject, Injector, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  arrivalGap,
  emailError,
  GUINEA_PHONE_ERROR,
  normalizeEmail,
  normalizeGuineaPhone,
  normalizePersonName,
  personNameError,
  VISIT_WAIT_MINUTES,
  type VisitStatus,
} from '@qms/shared';
import { Api } from '../../core/api';
import { apiMessage } from '../../core/api-message';
import { AuthStore } from '../../core/auth.store';
import { I18n, type I18nKey } from '../../core/i18n';
import type { Agency, Visit } from '../../core/models';
import { gapText, ruleText } from '../../core/rule-text';
import { Toaster } from '../../core/toast';
import { TouchedFields } from '../../core/touched';
import { VisitAlerts } from '../../core/visit-alerts';
import { Icon } from '../../ui/icon';
import { PhoneField } from '../../ui/phone-field';

/** Libellé (clé de traduction) et teinte de badge de chaque état d'une visite. */
export const VISIT_STATUS_LABELS: Record<VisitStatus, { key: I18nKey; tone: string }> = {
  EXPECTED: { key: 'visit.status.EXPECTED', tone: 'is-info' },
  ARRIVED: { key: 'visit.status.ARRIVED', tone: 'is-warn' },
  WAITING: { key: 'visit.status.WAITING', tone: 'is-warn' },
  ACCEPTED: { key: 'visit.status.ACCEPTED', tone: 'is-ok' },
  REFUSED: { key: 'visit.status.REFUSED', tone: 'is-alert' },
  LEFT: { key: 'visit.status.LEFT', tone: '' },
  CANCELLED: { key: 'visit.status.CANCELLED', tone: '' },
};

/** Jour local AAAA-MM-JJ. */
function localDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * « Mes visiteurs » (slides 7 et 8) : chaque membre du personnel annonce ses visiteurs (la carte à
 * QR code leur part par e-mail), voit qui l'attend à l'accueil et répond (recevoir, patienter 10,
 * 20 ou 30 min, refuser avec un motif). Ses messages reprennent les e-mails envoyés.
 */
@Component({
  selector: 'app-visitors',
  imports: [Icon, PhoneField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './visitors.page.html',
  styleUrl: './visitors.page.scss',
})
export class VisitorsPage implements OnInit {
  private readonly api = inject(Api);
  private readonly auth = inject(AuthStore);
  private readonly toast = inject(Toaster);
  protected readonly alerts = inject(VisitAlerts);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;
  protected readonly tn = this.i18n.tn;

  protected readonly statusLabels = VISIT_STATUS_LABELS;
  protected readonly waits = VISIT_WAIT_MINUTES;
  protected readonly hm = (iso: string) => this.i18n.date(iso, { hour: '2-digit', minute: '2-digit' });

  protected readonly visits = signal<Visit[] | null>(null);
  protected readonly loadError = signal<string | null>(null);
  protected readonly busy = signal<string | null>(null);

  /** Visiteurs à l'accueil, en tête de page : ceux qui attendent une réponse. */
  protected readonly atReception = computed(() => (this.visits() ?? []).filter((v) => v.status === 'ARRIVED' || v.status === 'WAITING'));
  /** Les autres, par jour : aujourd'hui, demain, puis les jours suivants. */
  protected readonly days = computed(() => {
    const groups = new Map<string, Visit[]>();
    for (const v of this.visits() ?? []) {
      if (v.status === 'ARRIVED' || v.status === 'WAITING') continue;
      groups.set(v.visitDay, [...(groups.get(v.visitDay) ?? []), v]);
    }
    this.i18n.lang();
    return [...groups].map(([day, list]) => ({ day, label: this.dayLabel(day), list }));
  });

  // Nouveau rendez-vous
  protected readonly creating = signal(false);
  protected readonly agencies = signal<Pick<Agency, 'id' | 'name'>[]>([]);
  /** Administrateur du client (toutes les agences) : il choisit l'agence. */
  protected readonly clientLevel = computed(() => !this.auth.user()?.agencyId);
  protected readonly form = {
    agencyId: signal(''),
    name: signal(''),
    phone: signal(''),
    email: signal(''),
    purpose: signal(''),
    date: signal(localDay(new Date())),
    time: signal(''),
  };
  protected readonly today = localDay(new Date());
  protected readonly touched = new TouchedFields();
  protected readonly nameError = computed(() => (this.touched.has('name') ? ruleText(this.i18n.lang(), personNameError(this.form.name())) : null));
  protected readonly emailErr = computed(() => (this.touched.has('email') ? ruleText(this.i18n.lang(), emailError(this.form.email())) : null));
  protected readonly phoneError = computed(() =>
    this.touched.has('phone') && !normalizeGuineaPhone(this.form.phone()) ? ruleText(this.i18n.lang(), GUINEA_PHONE_ERROR) : null,
  );
  protected readonly formReady = computed(() => {
    const f = this.form;
    return (
      (!this.clientLevel() || !!f.agencyId()) &&
      personNameError(f.name()) === null &&
      !!normalizeGuineaPhone(f.phone()) &&
      emailError(f.email()) === null &&
      f.purpose().trim().length >= 2 &&
      !!f.date() &&
      !!f.time()
    );
  });
  protected readonly sending = signal(false);

  // Refus (motif) et annulation (confirmation), une visite à la fois.
  protected readonly refusing = signal<string | null>(null);
  protected readonly refuseReason = signal('');
  protected readonly confirmingCancel = signal<string | null>(null);

  ngOnInit(): void {
    this.alerts.start();
    this.alerts.arrivals$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => void this.loadVisits());
    if (this.clientLevel()) void this.loadAgencies();
    void this.load();
  }

  protected async load(): Promise<void> {
    await Promise.all([this.loadVisits(), this.alerts.refresh()]);
  }

  private async loadVisits(): Promise<void> {
    try {
      this.visits.set(await this.api.myVisits());
      this.loadError.set(null);
    } catch (e) {
      this.loadError.set(apiMessage(e));
    }
  }

  private async loadAgencies(): Promise<void> {
    try {
      this.agencies.set((await this.api.agencies()).map(({ id, name }) => ({ id, name })));
    } catch {
      this.agencies.set([]);
    }
  }

  protected openForm(): void {
    this.creating.set(true);
    // Le formulaire peut s'ouvrir sous un visiteur à l'accueil : on l'amène à l'écran.
    afterNextRender(
      () => {
        const first = this.host.nativeElement.querySelector<HTMLElement>(this.clientLevel() ? '#v-agency' : '#v-name');
        first?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
        first?.focus({ preventScroll: true });
      },
      { injector: this.injector },
    );
  }

  protected closeForm(): void {
    this.creating.set(false);
    const f = this.form;
    for (const s of [f.agencyId, f.name, f.phone, f.email, f.purpose, f.time]) s.set('');
    f.date.set(localDay(new Date()));
    this.touched.reset();
  }

  protected async send(): Promise<void> {
    if (!this.formReady() || this.sending()) return;
    const f = this.form;
    this.sending.set(true);
    try {
      const created = await this.api.inviteVisit({
        agencyId: this.clientLevel() ? f.agencyId() : this.auth.user()!.agencyId!,
        visitorName: normalizePersonName(f.name()),
        visitorPhone: normalizeGuineaPhone(f.phone()) ?? '',
        visitorEmail: normalizeEmail(f.email()),
        purpose: f.purpose().trim(),
        scheduledAt: new Date(`${f.date()}T${f.time()}:00`).toISOString(),
      });
      this.toast.success(this.t('visitors.toast.sent'), this.t('visitors.toast.sentText', { email: created.cardSentTo }));
      this.closeForm();
      await this.load();
    } catch (e) {
      this.toast.failure(this.t('visitors.toast.notSent'), e);
    } finally {
      this.sending.set(false);
    }
  }

  protected async accept(v: Visit): Promise<void> {
    await this.answer(v, { answer: 'ACCEPT' }, this.t('visitors.toast.accepted', { name: v.visitorName }));
  }

  protected async wait(v: Visit, minutes: number): Promise<void> {
    await this.answer(v, { answer: 'WAIT', waitMinutes: minutes }, this.t('visitors.toast.waiting', { name: v.visitorName, n: minutes }));
  }

  protected startRefuse(v: Visit): void {
    this.refusing.set(v.id);
    this.refuseReason.set('');
  }

  protected async refuse(v: Visit): Promise<void> {
    const comment = this.refuseReason().trim();
    if (comment.length < 3) return;
    await this.answer(v, { answer: 'REFUSE', comment }, this.t('visitors.toast.refused', { name: v.visitorName }));
    this.refusing.set(null);
  }

  private async answer(v: Visit, body: Parameters<Api['answerVisit']>[1], done: string): Promise<void> {
    if (this.busy()) return;
    this.busy.set(v.id);
    try {
      await this.api.answerVisit(v.id, body);
      this.toast.success(this.t('visitors.toast.answered'), done);
    } catch (e) {
      // Déjà répondu depuis l'e-mail, ou le visiteur est reparti : on montre l'état réel.
      this.toast.failure(this.t('visitors.toast.notAnswered'), e);
    } finally {
      this.busy.set(null);
    }
    await this.load();
  }

  protected async cancel(v: Visit): Promise<void> {
    if (this.busy()) return;
    this.busy.set(v.id);
    try {
      await this.api.cancelVisit(v.id);
      this.toast.success(this.t('visitors.toast.cancelled'), this.t('visitors.toast.cancelledText', { name: v.visitorName }));
      this.confirmingCancel.set(null);
    } catch (e) {
      this.toast.failure(this.t('visitors.toast.notCancelled'), e);
    } finally {
      this.busy.set(null);
    }
    await this.load();
  }

  protected async markRead(id: string): Promise<void> {
    try {
      await this.alerts.markRead(id);
    } catch (e) {
      this.toast.failure(this.t('visitors.toast.notRead'), e);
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

  /** Écart avec l'heure prévue (« en avance de 1 h 58 min »), pour décider ; null sans rendez-vous. */
  protected gap(v: Visit): { text: string; tone: string } | null {
    if (v.kind !== 'INVITED' || !v.scheduledAt || !v.arrivedAt) return null;
    const gap = arrivalGap(new Date(v.scheduledAt), new Date(v.arrivedAt));
    return { text: gapText(this.i18n.lang(), gap), tone: gap === 'à l’heure' ? 'is-ok' : 'is-warn' };
  }

  protected when(iso: string): string {
    const d = new Date(iso);
    return localDay(d) === this.today ? this.hm(iso) : `${this.i18n.date(d, { day: 'numeric', month: 'long' })}, ${this.hm(iso)}`;
  }

  protected val(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }

  private dayLabel(day: string): string {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    if (day === this.today) return this.t('visitors.today');
    if (day === localDay(tomorrow)) return this.t('visitors.tomorrow');
    const [y, m, d] = day.split('-').map(Number);
    const label = this.i18n.date(new Date(y!, m! - 1, d!), { weekday: 'long', day: 'numeric', month: 'long' });
    return label.charAt(0).toUpperCase() + label.slice(1);
  }
}
