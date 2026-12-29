import { ChangeDetectionStrategy, Component, computed, effect, inject, input, OnDestroy, signal, untracked } from '@angular/core';
import { arrivalGap, VISIT_OPEN_FOR_ANSWER, VISIT_WAIT_MINUTES, type VisitAnswer } from '@qms/shared';
import { Api } from '../../core/api';
import { apiMessage } from '../../core/api-message';
import { BrandTheme } from '../../core/brand-theme';
import { I18n, type I18nKey } from '../../core/i18n';
import type { VisitAnswerPage } from '../../core/models';
import { gapText } from '../../core/rule-text';
import { Icon } from '../../ui/icon';
import { LanguageSwitch } from '../../ui/language-switch';

/** Les choix tels qu'ils arrivent dans le lien de l'e-mail (`?choix=…`). */
type Choice = 'recevoir' | `patienter-${(typeof VISIT_WAIT_MINUTES)[number]}` | 'refuser';

interface Option {
  value: Choice;
  label: I18nKey;
  minutes?: number;
  hint?: I18nKey;
}

const OPTIONS: Option[] = [
  { value: 'recevoir', label: 'answer.receive', hint: 'answer.receiveHint' },
  ...VISIT_WAIT_MINUTES.map((m): Option => ({ value: `patienter-${m}`, label: 'answer.wait', minutes: m })),
  { value: 'refuser', label: 'answer.refuse', hint: 'answer.refuseHint' },
];

/**
 * Réponse de l'hôte depuis son e-mail (`/visite/<jeton>?choix=recevoir|patienter-10|…|refuser`),
 * sans se connecter. Le choix du bouton de l'e-mail est présélectionné mais **rien n'est envoyé
 * sans un clic** : un antivirus de messagerie qui ouvre le lien ne répond jamais à la place de
 * l'hôte. Page aux couleurs du client, lisible sur un téléphone.
 */
@Component({
  selector: 'app-visit-answer',
  imports: [Icon, LanguageSwitch],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './visit-answer.page.html',
  styleUrl: './visit-answer.page.scss',
})
export class VisitAnswerPageComponent implements OnDestroy {
  private readonly api = inject(Api);
  private readonly theme = inject(BrandTheme);
  protected readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;
  private readonly hm = (iso: string) => this.i18n.date(iso, { hour: '2-digit', minute: '2-digit' });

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
  /** Visite telle que renvoyée après une réponse envoyée depuis cette page. */
  protected readonly sent = signal<VisitAnswerPage | null>(null);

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
    if (c === 'refuser') return this.t('answer.confirmRefuse');
    if (c?.startsWith('patienter-')) return this.t('answer.confirmWait', { visitor: name, n: c.slice('patienter-'.length) });
    if (c === 'recevoir') return this.t('answer.confirmReceive', { visitor: name });
    return this.t('answer.choose');
  });

  /** Situation dite à l'hôte : réponse envoyée, ou état de la visite quand il n'y a plus à répondre. */
  protected readonly status = computed(() => {
    const sent = this.sent();
    if (sent) return this.sentMessage(sent);
    const v = this.visit();
    if (!v) return null;
    switch (v.status) {
      case 'ACCEPTED':
        return this.t('answer.already.accepted', { visitor: v.visitorName });
      case 'REFUSED':
        return v.answerComment ? this.t('answer.already.refusedReason', { reason: v.answerComment }) : this.t('answer.already.refused');
      case 'LEFT':
        return this.t('answer.left', { visitor: v.visitorName });
      case 'CANCELLED':
        return this.t('answer.cancelled');
      case 'EXPECTED':
        return this.t('answer.expected', { visitor: v.visitorName });
      case 'WAITING':
        return v.waitUntil ? this.t('answer.waitingUntil', { visitor: v.visitorName, time: this.hm(v.waitUntil) }) : null;
      default:
        return null;
    }
  });

  protected readonly arrival = computed(() => {
    const v = this.visit();
    if (!v?.arrivedAt) return null;
    const time = this.hm(v.arrivedAt);
    return v.kind === 'INVITED' && v.scheduledAt
      ? this.t('visitors.arrivedScheduled', { time, scheduled: this.hm(v.scheduledAt) })
      : this.t('visitors.arrived', { time });
  });
  protected readonly gap = computed(() => {
    const v = this.visit();
    if (v?.kind !== 'INVITED' || !v.scheduledAt || !v.arrivedAt) return null;
    const gap = arrivalGap(new Date(v.scheduledAt), new Date(v.arrivedAt));
    return { text: gapText(this.i18n.lang(), gap), tone: gap === 'à l’heure' ? 'is-ok' : 'is-warn' };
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
        // Pas de connexion ici : la page parle la langue que l'hôte a choisie sur son compte.
        if (v.language) this.i18n.use(v.language);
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
      this.sent.set(updated);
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
    if (v.status === 'ACCEPTED') return this.t('answer.sent.accepted', { visitor: v.visitorName });
    if (v.status === 'REFUSED') return this.t('answer.sent.refused', { visitor: v.visitorName });
    if (v.status === 'WAITING' && v.waitUntil) return this.t('answer.sent.waiting', { visitor: v.visitorName, time: this.hm(v.waitUntil) });
    return this.t('answer.sent');
  }

  /** « de Moussa », « d’Alpha » devant une voyelle ; le nom seul en anglais. */
  protected of(name: string): string {
    if (this.i18n.lang() !== 'fr') return name;
    return /^[aeiouyàâéèêîôû]/i.test(name) ? `d’${name}` : `de ${name}`;
  }

  protected val(e: Event): string {
    return (e.target as HTMLTextAreaElement).value;
  }
}
