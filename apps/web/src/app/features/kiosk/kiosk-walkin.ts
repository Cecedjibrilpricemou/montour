import { afterNextRender, ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import {
  formatGuineaPhoneInput,
  GUINEA_PHONE_ERROR,
  normalizeGuineaPhone,
  normalizePersonName,
  PERSON_NAME_MAX,
  personNameError,
} from '@qms/shared';
import { NgTemplateOutlet } from '@angular/common';
import { Api } from '../../core/api';
import { apiMessage } from '../../core/api-message';
import type { I18nKey } from '../../core/i18n';
import { KioskLanguage } from '../../core/kiosk-language';
import {
  KioskVoice,
  walkInConfirmPhrase,
  walkInHostPhrase,
  walkInNamePhrase,
  walkInPhonePhrase,
  walkInPurposePhrase,
  walkInSentPhrase,
} from '../../core/kiosk-voice';
import type { KioskVisit, VisitHost } from '../../core/models';
import { Icon } from '../../ui/icon';

export type WalkInStep = 'host' | 'name' | 'phone' | 'purpose' | 'confirm';
const ORDER: WalkInStep[] = ['host', 'name', 'phone', 'purpose', 'confirm'];

/** Clavier AZERTY, comme ceux vendus en Guinée, avec les lettres accentuées des noms. */
const LETTER_ROWS = ['AZERTYUIOP', 'QSDFGHJKLM', "WXCVBNÉÈ'-"].map((r) => [...r]);
const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
/** Motifs fréquents, touchés plutôt que tapés (dans la langue du visiteur). */
const PURPOSE_KEYS: I18nKey[] = [
  'kiosk.walkin.purpose.meeting',
  'kiosk.walkin.purpose.delivery',
  'kiosk.walkin.purpose.interview',
  'kiosk.walkin.purpose.documents',
  'kiosk.walkin.purpose.personal',
];
const PURPOSE_MAX = 200;
const QUERY_MAX = 40;
/** Au-delà, il faut taper les premières lettres : la liste reste lisible d'un coup d'œil. */
const SHOWN = 6;

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** « ma c » trouve « Mamadou Camara » : chaque mot tapé commence un mot du nom. */
function matches(name: string, query: string): boolean {
  const words = plain(name).split(/[\s'-]+/);
  return plain(query)
    .split(/\s+/)
    .filter(Boolean)
    .every((q) => words.some((w) => w.startsWith(q)));
}

/**
 * Borne, « Je viens voir quelqu'un » : visiteur sans rendez-vous. Quatre étapes au doigt (personne
 * demandée, nom, téléphone, motif), un récapitulatif, puis la personne est prévenue par le serveur
 * et répond ; l'accueil transmet sa réponse au visiteur. Clavier physique accepté aussi.
 */
@Component({
  selector: 'app-kiosk-walkin',
  imports: [Icon, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './kiosk-walkin.html',
  styleUrl: './kiosk-walkin.scss',
  host: { '(document:keydown)': 'onKey($event)' },
})
export class KioskWalkInPanel {
  readonly agencyId = input.required<string>();
  /** Le visiteur a fini (« Terminé »). */
  readonly closed = output<void>();

  private readonly api = inject(Api);
  private readonly voice = inject(KioskVoice);
  private readonly kiosk = inject(KioskLanguage);
  protected readonly t = this.kiosk.t;

  protected readonly letterRows = LETTER_ROWS;
  protected readonly digits = DIGITS;
  protected readonly purposes = computed(() => PURPOSE_KEYS.map((k) => this.t(k)));
  protected readonly inputSteps = ORDER.length - 1;

  protected readonly step = signal<WalkInStep>('host');
  protected readonly hosts = signal<VisitHost[] | null>(null);
  protected readonly loadError = signal<string | null>(null);
  protected readonly query = signal('');
  protected readonly host = signal<VisitHost | null>(null);
  protected readonly name = signal('');
  protected readonly phone = signal('');
  protected readonly purpose = signal('');
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly sent = signal<KioskVisit | null>(null);

  protected readonly index = computed(() => ORDER.indexOf(this.step()) + 1);
  protected readonly found = computed(() => (this.hosts() ?? []).filter((h) => matches(h.fullName, this.query())));
  protected readonly shown = computed(() => this.found().slice(0, SHOWN));
  protected readonly phoneShown = computed(() => `+224 ${formatGuineaPhoneInput(this.phone())}`.trim());
  protected readonly canContinue = computed(() => {
    switch (this.step()) {
      case 'name':
        return normalizePersonName(this.name()).length > 0;
      case 'phone':
        return this.phone().length === 9;
      case 'purpose':
        return this.purpose().trim().length >= 2;
      default:
        return false;
    }
  });

  constructor() {
    afterNextRender(() => {
      this.voice.speak(walkInHostPhrase(this.kiosk.lang()));
      void this.loadHosts();
    });
  }

  /** Redit la consigne de l'écran affiché (« Réécouter »). */
  replay(): void {
    const s = this.sent();
    this.voice.speak(s ? walkInSentPhrase(s.hostName, this.kiosk.lang()) : (this.error() ?? this.phrase()));
  }

  /** « Retour » de la borne : étape précédente ; false sur la première (retour à l'accueil). */
  back(): boolean {
    const i = ORDER.indexOf(this.step());
    if (this.sent() || i === 0) return false;
    this.go(ORDER[i - 1]);
    return true;
  }

  protected chooseHost(h: VisitHost): void {
    this.host.set(h);
    this.go('name');
  }

  protected edit(step: WalkInStep): void {
    this.go(step);
  }

  /** Une touche de l'écran ou du clavier physique, pour le champ de l'étape affichée. */
  protected press(key: string): void {
    if (this.busy() || this.sent()) return;
    this.error.set(null);
    const step = this.step();
    if (step === 'host') this.query.update((q) => (q + key.toUpperCase()).slice(0, QUERY_MAX));
    else if (step === 'name') this.name.update((n) => (n + nameCase(n, key)).slice(0, PERSON_NAME_MAX));
    else if (step === 'purpose') this.purpose.update((p) => (p + (p ? key.toLowerCase() : key.toUpperCase())).slice(0, PURPOSE_MAX));
    else if (step === 'phone' && /^\d$/.test(key)) this.phone.update((d) => (d.length < 9 ? d + key : d));
  }

  protected space(): void {
    const step = this.step();
    const text = step === 'host' ? this.query() : step === 'name' ? this.name() : step === 'purpose' ? this.purpose() : '';
    if (text && !text.endsWith(' ')) this.press(' ');
  }

  protected erase(): void {
    this.error.set(null);
    const cut = (s: string) => s.slice(0, -1);
    const step = this.step();
    if (step === 'host') this.query.update(cut);
    else if (step === 'name') this.name.update(cut);
    else if (step === 'phone') this.phone.update(cut);
    else if (step === 'purpose') this.purpose.update(cut);
  }

  protected pickPurpose(p: string): void {
    this.error.set(null);
    this.purpose.set(p);
  }

  /** « Continuer » : l'étape est vérifiée avant de passer à la suivante. */
  protected next(): void {
    if (!this.canContinue()) return;
    const step = this.step();
    let problem: string | null = null;
    const fr = this.kiosk.lang() === 'fr';
    if (step === 'name') {
      const invalid = personNameError(this.name());
      problem = invalid && !fr ? this.t('kiosk.walkin.nameError') : invalid;
    }
    else if (step === 'phone') problem = normalizeGuineaPhone(this.phone()) ? null : fr ? GUINEA_PHONE_ERROR : this.t('kiosk.walkin.phoneError');
    if (problem) {
      this.error.set(problem);
      this.voice.speak(problem);
      return;
    }
    if (step === 'name') this.name.set(normalizePersonName(this.name()));
    if (step === 'purpose') this.purpose.set(this.purpose().trim());
    // Après « Modifier », on revient au récapitulatif dès que tout est rempli.
    this.go(this.complete() ? 'confirm' : ORDER[ORDER.indexOf(step) + 1]);
  }

  protected async submit(): Promise<void> {
    const host = this.host();
    const phone = normalizeGuineaPhone(this.phone());
    if (!host || !phone || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const visit = await this.api.kioskWalkIn(this.agencyId(), {
        hostUserId: host.id,
        visitorName: normalizePersonName(this.name()),
        visitorPhone: phone,
        purpose: this.purpose().trim(),
      });
      this.sent.set(visit);
      this.voice.speak(walkInSentPhrase(visit.hostName, this.kiosk.lang()));
    } catch (e) {
      // Les messages du serveur sont en français : en anglais, une consigne générale.
      const message = this.kiosk.lang() === 'fr' ? apiMessage(e, this.t('kiosk.error.offline')) : this.t('kiosk.error.askReception');
      this.error.set(message);
      this.voice.speak(message);
    } finally {
      this.busy.set(false);
    }
  }

  protected done(): void {
    this.closed.emit();
  }

  /** Clavier physique : lettres (chiffres au téléphone), espace, effacement, Entrée. */
  protected onKey(e: KeyboardEvent): void {
    if (this.sent() || this.hosts() === null) return;
    const step = this.step();
    if (e.key === 'Enter') {
      if (step === 'host' && this.found().length === 1) this.chooseHost(this.found()[0]);
      else if (step === 'confirm') void this.submit();
      else this.next();
    } else if (e.key === 'Backspace') {
      this.erase();
    } else if (e.key === ' ') {
      this.space();
    } else if (e.key.length === 1) {
      if (step === 'phone' ? /^\d$/.test(e.key) : /^[\p{L}'’-]$/u.test(e.key)) this.press(e.key === '’' ? "'" : e.key);
    }
  }

  private complete(): boolean {
    return (
      !!this.host() &&
      !personNameError(this.name()) &&
      !!normalizeGuineaPhone(this.phone()) &&
      this.purpose().trim().length >= 2
    );
  }

  private go(step: WalkInStep): void {
    this.error.set(null);
    this.step.set(step);
    this.voice.speak(this.phrase());
  }

  private phrase(): string {
    const lang = this.kiosk.lang();
    switch (this.step()) {
      case 'host':
        return walkInHostPhrase(lang);
      case 'name':
        return walkInNamePhrase(lang);
      case 'phone':
        return walkInPhonePhrase(lang);
      case 'purpose':
        return walkInPurposePhrase(lang);
      case 'confirm':
        return walkInConfirmPhrase(this.host()?.fullName ?? '', lang);
    }
  }

  private async loadHosts(): Promise<void> {
    try {
      this.hosts.set(await this.api.kioskHosts(this.agencyId()));
    } catch (e) {
      this.loadError.set(this.kiosk.lang() === 'fr' ? apiMessage(e, this.t('kiosk.error.offline')) : this.t('kiosk.error.askReception'));
    }
  }
}

/** Nom tapé en capitales : capitale en début de mot (après espace, trait d'union, apostrophe). */
function nameCase(text: string, key: string): string {
  const startOfWord = !text || /[\s'-]$/.test(text);
  return startOfWord ? key.toLocaleUpperCase('fr') : key.toLocaleLowerCase('fr');
}
