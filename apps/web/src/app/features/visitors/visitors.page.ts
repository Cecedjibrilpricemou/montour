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
import type { Agency, Visit } from '../../core/models';
import { Toaster } from '../../core/toast';
import { TouchedFields } from '../../core/touched';
import { VisitAlerts } from '../../core/visit-alerts';
import { Icon } from '../../ui/icon';
import { PhoneField } from '../../ui/phone-field';

/** Libellé et teinte de badge de chaque état d'une visite. */
export const VISIT_STATUS_LABELS: Record<VisitStatus, { label: string; tone: string }> = {
  EXPECTED: { label: 'Attendu', tone: 'is-info' },
  ARRIVED: { label: 'À l’accueil', tone: 'is-warn' },
  WAITING: { label: 'Patiente', tone: 'is-warn' },
  ACCEPTED: { label: 'Reçu', tone: 'is-ok' },
  REFUSED: { label: 'Refusé', tone: 'is-alert' },
  LEFT: { label: 'Reparti', tone: '' },
  CANCELLED: { label: 'Annulé', tone: '' },
};

/** Jour local AAAA-MM-JJ. */
function localDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const hm = (iso: string) => new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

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

  protected readonly statusLabels = VISIT_STATUS_LABELS;
  protected readonly waits = VISIT_WAIT_MINUTES;
  protected readonly hm = hm;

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
  protected readonly nameError = computed(() => (this.touched.has('name') ? personNameError(this.form.name()) : null));
  protected readonly emailErr = computed(() => (this.touched.has('email') ? emailError(this.form.email()) : null));
  protected readonly phoneError = computed(() =>
    this.touched.has('phone') && !normalizeGuineaPhone(this.form.phone()) ? GUINEA_PHONE_ERROR : null,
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
      this.toast.success('Rendez-vous envoyé', `La carte (code et QR code) a été envoyée à ${created.cardSentTo}.`);
      this.closeForm();
      await this.load();
    } catch (e) {
      this.toast.failure('Rendez-vous non envoyé', e);
    } finally {
      this.sending.set(false);
    }
  }

  protected async accept(v: Visit): Promise<void> {
    await this.answer(v, { answer: 'ACCEPT' }, `L’accueil sait que vous recevez ${v.visitorName}.`);
  }

  protected async wait(v: Visit, minutes: number): Promise<void> {
    await this.answer(v, { answer: 'WAIT', waitMinutes: minutes }, `L’accueil fait patienter ${v.visitorName} ${minutes} min.`);
  }

  protected startRefuse(v: Visit): void {
    this.refusing.set(v.id);
    this.refuseReason.set('');
  }

  protected async refuse(v: Visit): Promise<void> {
    const comment = this.refuseReason().trim();
    if (comment.length < 3) return;
    await this.answer(v, { answer: 'REFUSE', comment }, `L’accueil explique à ${v.visitorName} que vous ne pouvez pas le recevoir.`);
    this.refusing.set(null);
  }

  private async answer(v: Visit, body: Parameters<Api['answerVisit']>[1], done: string): Promise<void> {
    if (this.busy()) return;
    this.busy.set(v.id);
    try {
      await this.api.answerVisit(v.id, body);
      this.toast.success('Réponse envoyée', done);
    } catch (e) {
      // Déjà répondu depuis l'e-mail, ou le visiteur est reparti : on montre l'état réel.
      this.toast.failure('Réponse non envoyée', e);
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
      this.toast.success('Rendez-vous annulé', `${v.visitorName} est prévenu par e-mail.`);
      this.confirmingCancel.set(null);
    } catch (e) {
      this.toast.failure('Annulation impossible', e);
    } finally {
      this.busy.set(null);
    }
    await this.load();
  }

  protected async markRead(id: string): Promise<void> {
    try {
      await this.alerts.markRead(id);
    } catch (e) {
      this.toast.failure('Message non marqué comme lu', e);
    }
  }

  /** « Arrivé(e) à 10:02, prévu à 12:00 » ; sans rendez-vous, l'heure d'arrivée seule. */
  protected arrival(v: Visit): string {
    if (!v.arrivedAt) return '';
    const base = `Arrivé(e) à ${hm(v.arrivedAt)}`;
    return v.kind === 'INVITED' && v.scheduledAt ? `${base}, prévu à ${hm(v.scheduledAt)}` : base;
  }

  /** Écart avec l'heure prévue (« en avance de 1 h 58 min »), pour décider ; null sans rendez-vous. */
  protected gap(v: Visit): { text: string; tone: string } | null {
    if (v.kind !== 'INVITED' || !v.scheduledAt || !v.arrivedAt) return null;
    const text = arrivalGap(new Date(v.scheduledAt), new Date(v.arrivedAt));
    return { text, tone: text === 'à l’heure' ? 'is-ok' : 'is-warn' };
  }

  protected when(iso: string): string {
    const d = new Date(iso);
    return localDay(d) === this.today ? hm(iso) : `${new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' }).format(d)}, ${hm(iso)}`;
  }

  protected val(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }

  private dayLabel(day: string): string {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    if (day === this.today) return 'Aujourd’hui';
    if (day === localDay(tomorrow)) return 'Demain';
    const [y, m, d] = day.split('-').map(Number);
    const label = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(y!, m! - 1, d!));
    return label.charAt(0).toUpperCase() + label.slice(1);
  }
}
