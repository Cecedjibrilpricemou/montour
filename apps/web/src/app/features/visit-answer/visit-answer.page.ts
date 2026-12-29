import { ChangeDetectionStrategy, Component, computed, effect, inject, input, OnDestroy, signal, untracked } from '@angular/core';
import { arrivalGap, VISIT_OPEN_FOR_ANSWER, VISIT_WAIT_MINUTES, type VisitAnswer } from '@qms/shared';
import { Api } from '../../core/api';
import { apiMessage } from '../../core/api-message';
import { BrandTheme } from '../../core/brand-theme';
import type { VisitAnswerPage } from '../../core/models';
import { Icon } from '../../ui/icon';

/** Les choix tels qu'ils arrivent dans le lien de l'e-mail (`?choix=…`). */
type Choice = 'recevoir' | `patienter-${(typeof VISIT_WAIT_MINUTES)[number]}` | 'refuser';

interface Option {
  value: Choice;
  label: string;
  hint?: string;
}

const OPTIONS: Option[] = [
  { value: 'recevoir', label: 'Recevoir', hint: 'L’accueil l’accompagne jusqu’à vous.' },
  ...VISIT_WAIT_MINUTES.map((m) => ({ value: `patienter-${m}` as Choice, label: `Patienter ${m} min` })),
  { value: 'refuser', label: 'Refuser', hint: 'Avec un motif, que l’accueil lui transmet.' },
];

const hm = (iso: string) => new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

/**
 * Réponse de l'hôte depuis son e-mail (`/visite/<jeton>?choix=recevoir|patienter-10|…|refuser`),
 * sans se connecter. Le choix du bouton de l'e-mail est présélectionné mais **rien n'est envoyé
 * sans un clic** : un antivirus de messagerie qui ouvre le lien ne répond jamais à la place de
 * l'hôte. Page aux couleurs du client, lisible sur un téléphone.
 */
@Component({
  selector: 'app-visit-answer',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './visit-answer.page.html',
  styleUrl: './visit-answer.page.scss',
})
export class VisitAnswerPageComponent implements OnDestroy {
  private readonly api = inject(Api);
  private readonly theme = inject(BrandTheme);

  /** Jeton du lien personnel (route `/visite/:token`). */
  readonly token = input.required<string>();
  /** Bouton cliqué dans l'e-mail (paramètre `choix`). */
  readonly choix = input<string | undefined>();

  protected readonly options = OPTIONS;
  protected readonly visit = signal<VisitAnswerPage | null>(null);
  protected readonly notFound = signal<string | null>(null);
  protected readonly choice = signal<Choice | null>(null);
  protected readonly motif = signal('');
  protected readonly sending = signal(false);
  protected readonly error = signal<string | null>(null);
  /** Message après une réponse envoyée depuis cette page. */
  protected readonly sent = signal<string | null>(null);

  protected readonly open = computed(() => {
    const v = this.visit();
    return !!v && VISIT_OPEN_FOR_ANSWER.includes(v.status);
  });
  protected readonly ready = computed(() => {
    const c = this.choice();
    return !!c && (c !== 'refuser' || this.motif().trim().length >= 3) && !this.sending();
  });
  protected readonly confirmLabel = computed(() => {
    const name = this.visit()?.visitorName ?? '';
    const c = this.choice();
    if (c === 'refuser') return 'Confirmer le refus';
    if (c?.startsWith('patienter-')) return `Confirmer : faire patienter ${name} ${c.slice('patienter-'.length)} min`;
    if (c === 'recevoir') return `Confirmer : recevoir ${name}`;
    return 'Choisissez une réponse';
  });

  /** Situation dite à l'hôte : réponse envoyée, ou état de la visite quand il n'y a plus à répondre. */
  protected readonly status = computed(() => {
    const sent = this.sent();
    if (sent) return sent;
    const v = this.visit();
    if (!v) return null;
    switch (v.status) {
      case 'ACCEPTED':
        return `Vous avez déjà répondu : vous recevez ${v.visitorName}.`;
      case 'REFUSED':
        return `Vous avez déjà répondu : visite refusée${v.answerComment ? ` (motif : ${v.answerComment})` : ''}.`;
      case 'LEFT':
        return `${v.visitorName} est reparti(e).`;
      case 'CANCELLED':
        return 'Ce rendez-vous a été annulé.';
      case 'EXPECTED':
        return `${v.visitorName} n’est pas encore arrivé(e) : vous serez prévenu(e) à son arrivée.`;
      case 'WAITING':
        return v.waitUntil ? `${v.visitorName} patiente jusqu’à ${hm(v.waitUntil)}.` : null;
      default:
        return null;
    }
  });

  protected readonly arrival = computed(() => {
    const v = this.visit();
    if (!v?.arrivedAt) return null;
    const base = `Arrivé(e) à ${hm(v.arrivedAt)}`;
    return v.kind === 'INVITED' && v.scheduledAt ? `${base}, prévu à ${hm(v.scheduledAt)}` : base;
  });
  protected readonly gap = computed(() => {
    const v = this.visit();
    if (v?.kind !== 'INVITED' || !v.scheduledAt || !v.arrivedAt) return null;
    const text = arrivalGap(new Date(v.scheduledAt), new Date(v.arrivedAt));
    return { text, tone: text === 'à l’heure' ? 'is-ok' : 'is-warn' };
  });

  constructor() {
    effect(() => {
      const token = this.token();
      untracked(() => void this.load(token, true));
    });
  }

  ngOnDestroy(): void {
    this.theme.reset();
  }

  private async load(token: string, first: boolean): Promise<void> {
    try {
      const v = await this.api.visitByToken(token);
      this.visit.set(v);
      if (first) {
        void this.theme.forAgency(v.agencyId);
        const wanted = OPTIONS.find((o) => o.value === this.choix())?.value ?? null;
        if (VISIT_OPEN_FOR_ANSWER.includes(v.status)) this.choice.set(wanted);
      }
    } catch (e) {
      if (first) this.notFound.set(apiMessage(e));
      else this.error.set(apiMessage(e));
    }
  }

  protected pick(c: Choice): void {
    this.choice.set(c);
    this.error.set(null);
  }

  protected async confirm(): Promise<void> {
    const c = this.choice();
    const v = this.visit();
    if (!c || !v || !this.ready()) return;
    const body: { answer: VisitAnswer; waitMinutes?: number; comment?: string } =
      c === 'recevoir'
        ? { answer: 'ACCEPT' }
        : c === 'refuser'
          ? { answer: 'REFUSE', comment: this.motif().trim() }
          : { answer: 'WAIT', waitMinutes: Number(c.slice('patienter-'.length)) };
    this.sending.set(true);
    this.error.set(null);
    try {
      const updated = await this.api.answerVisitByToken(this.token(), body);
      this.visit.set(updated);
      this.sent.set(this.sentMessage(updated));
      this.choice.set(null);
      this.motif.set('');
    } catch (e) {
      // Réponse donnée entre-temps (plateforme, autre lien) : on montre l'état réel.
      this.error.set(apiMessage(e));
      this.sent.set(null);
      await this.load(this.token(), false);
    } finally {
      this.sending.set(false);
    }
  }

  private sentMessage(v: VisitAnswerPage): string {
    if (v.status === 'ACCEPTED') return `Réponse envoyée : l’accueil accompagne ${v.visitorName} jusqu’à vous.`;
    if (v.status === 'REFUSED') return `Réponse envoyée : l’accueil explique à ${v.visitorName} que vous ne pouvez pas le recevoir.`;
    if (v.status === 'WAITING' && v.waitUntil) return `Réponse envoyée : ${v.visitorName} patiente jusqu’à ${hm(v.waitUntil)}.`;
    return 'Réponse envoyée.';
  }

  /** « de Moussa », « d’Alpha » devant une voyelle. */
  protected of(name: string): string {
    return /^[aeiouyàâéèêîôû]/i.test(name) ? `d’${name}` : `de ${name}`;
  }

  protected val(e: Event): string {
    return (e.target as HTMLTextAreaElement).value;
  }
}
