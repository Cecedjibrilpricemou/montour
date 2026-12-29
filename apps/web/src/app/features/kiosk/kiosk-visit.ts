import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  OnDestroy,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { normalizeVisitCode, VISIT_CODE_ALPHABET, VISIT_CODE_LENGTH } from '@qms/shared';
import { Api } from '../../core/api';
import { apiMessage } from '../../core/api-message';
import { KioskLanguage } from '../../core/kiosk-language';
import { KioskVoice, visitArrivedPhrase, visitScanPhrase } from '../../core/kiosk-voice';
import type { KioskVisit } from '../../core/models';
import { QrScanner } from '../../core/qr-scanner';
import { Icon } from '../../ui/icon';

/** Un même QR code refusé n'est pas renvoyé avant ce délai (il reste devant la caméra). */
const RESCAN_MS = 4_000;

/**
 * Borne, « J'ai un rendez-vous » (slide 8) : trois façons de donner le code de sa carte, toutes
 * possibles en même temps :
 * - QR code de l'e-mail présenté devant la caméra ;
 * - lecteur de QR code branché en USB (il « tape » le code puis Entrée) ;
 * - code tapé au clavier de l'écran (chiffres et lettres sans I, L ni O).
 * La personne visitée est prévenue par le serveur ; la borne ne montre que son nom.
 */
@Component({
  selector: 'app-kiosk-visit',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './kiosk-visit.html',
  styleUrl: './kiosk-visit.scss',
  host: { '(document:keydown)': 'onKey($event)' },
})
export class KioskVisitPanel implements OnDestroy {
  readonly agencyId = input.required<string>();
  /** Le visiteur a fini (« Terminé »). */
  readonly closed = output<void>();

  private readonly api = inject(Api);
  private readonly scanner = inject(QrScanner);
  private readonly voice = inject(KioskVoice);
  private readonly kiosk = inject(KioskLanguage);
  protected readonly t = this.kiosk.t;
  private readonly video = viewChild<ElementRef<HTMLVideoElement>>('video');

  protected readonly keys = [...VISIT_CODE_ALPHABET];
  protected readonly length = VISIT_CODE_LENGTH;
  protected readonly code = signal('');
  protected readonly cells = computed(() => Array.from({ length: VISIT_CODE_LENGTH }, (_, i) => this.code()[i] ?? ''));
  protected readonly complete = computed(() => this.code().length === VISIT_CODE_LENGTH);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly arrived = signal<KioskVisit | null>(null);
  /** État de la caméra : en marche, absente ou refusée. */
  protected readonly camera = signal<'starting' | 'on' | 'off'>('starting');

  private stopCamera: (() => void) | null = null;
  private destroyed = false;
  private rejected: { code: string; at: number } | null = null;

  constructor() {
    afterNextRender(() => {
      this.voice.speak(visitScanPhrase(this.kiosk.lang()));
      void this.startCamera();
    });
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.cameraOff();
  }

  /** Redit la consigne de l'écran affiché (« Réécouter »). */
  replay(): void {
    const a = this.arrived();
    const lang = this.kiosk.lang();
    this.voice.speak(a ? visitArrivedPhrase(a.hostName, lang) : (this.error() ?? visitScanPhrase(lang)));
  }

  protected press(key: string): void {
    if (this.busy() || this.arrived()) return;
    this.error.set(null);
    this.code.update((c) => normalizeVisitCode(c + key).slice(0, VISIT_CODE_LENGTH));
  }

  protected erase(): void {
    this.error.set(null);
    this.code.update((c) => c.slice(0, -1));
  }

  /** Clavier physique ou lecteur USB : caractères du code, Effacement, Entrée. */
  protected onKey(e: KeyboardEvent): void {
    if (this.arrived()) return;
    if (e.key === 'Enter') {
      if (this.complete()) void this.submit();
    } else if (e.key === 'Backspace') {
      this.erase();
    } else if (e.key.length === 1) {
      const ch = normalizeVisitCode(e.key);
      if (ch && VISIT_CODE_ALPHABET.includes(ch)) this.press(ch);
    }
  }

  protected async submit(code = this.code()): Promise<void> {
    if (this.busy() || code.length !== VISIT_CODE_LENGTH) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const visit = await this.api.kioskVisitCheckIn(this.agencyId(), code);
      this.cameraOff();
      this.arrived.set(visit);
      this.voice.speak(visitArrivedPhrase(visit.hostName, this.kiosk.lang()));
    } catch (e) {
      this.rejected = { code, at: Date.now() };
      // Les messages du serveur sont en français : en anglais, une consigne générale.
      const fr = this.kiosk.lang() === 'fr';
      const message = fr ? apiMessage(e, this.t('kiosk.error.offline')) : this.t('kiosk.error.askReception');
      this.error.set(message);
      this.voice.speak(message);
    } finally {
      this.busy.set(false);
    }
  }

  protected done(): void {
    this.closed.emit();
  }

  /** QR code lu par la caméra : envoyé aussitôt s'il a la forme d'un code de rendez-vous. */
  private onScan(text: string): void {
    const code = normalizeVisitCode(text);
    if (code.length !== VISIT_CODE_LENGTH || this.busy() || this.arrived()) return;
    if (this.rejected?.code === code && Date.now() - this.rejected.at < RESCAN_MS) return;
    this.code.set(code);
    void this.submit(code);
  }

  private async startCamera(): Promise<void> {
    const video = this.video()?.nativeElement;
    if (!video) return;
    const stop = await this.scanner.start(video, (text) => this.onScan(text));
    if (this.destroyed || this.arrived()) {
      stop?.();
      return;
    }
    this.stopCamera = stop;
    this.camera.set(stop ? 'on' : 'off');
  }

  private cameraOff(): void {
    this.stopCamera?.();
    this.stopCamera = null;
  }
}
