import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, inject, Injector, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import type { UiLanguage } from '@qms/shared';
import { Toaster } from '../../core/toast';
import { Api } from '../../core/api';
import { apiMessage, AuthStore } from '../../core/auth.store';
import { I18n } from '../../core/i18n';
import type { OtpChallenge } from '../../core/models';
import { Flaps } from '../../ui/flaps';
import { Icon } from '../../ui/icon';
import { LanguageSwitch } from '../../ui/language-switch';

type ServerState = 'checking' | 'agency' | 'cloud' | 'down';

/**
 * Connexion du personnel en une ou deux étapes : mot de passe, puis — si activé — code reçu par
 * e-mail, saisi dans six cases (un chiffre par case ; un code collé est réparti).
 * À gauche, le tableau des départs (décor, ignoré des lecteurs d'écran) ; à droite, le
 * formulaire au bord perforé, comme un ticket détaché du rouleau. Français ou anglais.
 */
@Component({
  selector: 'app-login',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, Flaps, LanguageSwitch],
  template: `
    <main class="login">
      <aside class="board" aria-hidden="true">
        <div class="brand"><span class="mark">M</span> MonTour</div>
        <div class="now">
          <p class="now-label">{{ t('login.board.now') }}</p>
          <div class="call">
            <app-flaps value="C-024" />
            <span class="to"><small>{{ t('login.board.counter') }}</small><strong>3</strong></span>
          </div>
          <div class="rows">
            @for (r of rows; track r.num) {
              <div class="row">
                <span class="letter" [style.background]="r.color">{{ r.letter }}</span>
                <b>{{ r.num }} <span>{{ t($any('login.board.service.' + r.letter)) }}</span></b>
                <em>{{ t('login.board.counterN', { n: r.counter }) }}</em>
              </div>
            }
          </div>
        </div>
        <div class="tagline">
          <strong>{{ t('login.tagline') }}</strong>
          <span>{{ t('login.taglineSub') }}</span>
        </div>
      </aside>

      <section class="pane">
        <div class="top"><app-language-switch (choose)="chooseLanguage($event)" /></div>

        <div class="inner">
          <div class="brand small" aria-hidden="true"><span class="mark">M</span> MonTour</div>
          @if (!otp()) {
            <form (submit)="submit($event)" novalidate>
              <header>
                <h1>{{ t('login.title') }}</h1>
                <p class="lead">{{ t('login.lead') }}</p>
              </header>
              <div class="field">
                <label for="email">{{ t('login.email') }}</label>
                <input id="email" type="email" autocomplete="username" required [value]="email()" (input)="email.set(val($event))" />
              </div>
              <div class="field">
                <label for="password">{{ t('login.password') }}</label>
                <div class="pw">
                  <input
                    id="password"
                    [type]="showPassword() ? 'text' : 'password'"
                    autocomplete="current-password"
                    required
                    [value]="password()"
                    (input)="password.set(val($event))"
                  />
                  <button
                    type="button"
                    class="btn btn-ghost reveal"
                    [attr.aria-label]="showPassword() ? t('login.hidePassword') : t('login.showPassword')"
                    [attr.aria-pressed]="showPassword()"
                    (click)="showPassword.set(!showPassword())"
                  >
                    <app-icon [name]="showPassword() ? 'eye-off' : 'eye'" />
                  </button>
                </div>
              </div>
              <div class="forgot">
                <button type="button" class="btn link" aria-controls="forgot-help" [attr.aria-expanded]="forgot()" (click)="forgot.set(!forgot())">
                  {{ t('login.forgot') }}
                </button>
                @if (forgot()) {
                  <p id="forgot-help" class="hint">{{ t('login.forgotHelp') }}</p>
                }
              </div>
              @if (error()) {
                <p class="notice is-alert" role="alert"><app-icon name="alert" [size]="18" />{{ error() }}</p>
              }
              <button class="btn btn-primary submit" type="submit" [disabled]="busy()">
                {{ busy() ? t('login.submitting') : t('login.submit') }}
              </button>
            </form>
          } @else {
            <form (submit)="submitCode($event)" novalidate>
              <header>
                <span class="step-icon"><app-icon name="mail" [size]="26" /></span>
                <h1>{{ t('login.otp.title') }}</h1>
                <p class="lead">{{ t('login.otp.lead', { email: otp()!.email }) }}</p>
              </header>
              <fieldset class="field">
                <legend id="code-label">{{ t('login.otp.code') }}</legend>
                <div class="otp" data-testid="otp" role="group" aria-labelledby="code-label">
                  @for (cell of cells(); track $index) {
                    <input
                      type="text"
                      inputmode="numeric"
                      pattern="[0-9]*"
                      autocomplete="off"
                      [attr.aria-label]="t('login.otp.digit', { n: $index + 1 })"
                      [value]="cell"
                      [class.filled]="cell"
                      (focus)="select($event)"
                      (input)="onCell($index, $event)"
                      (keydown)="onKey($index, $event)"
                      (paste)="onPaste($index, $event)"
                    />
                  }
                </div>
              </fieldset>
              @if (error()) {
                <p class="notice is-alert" role="alert"><app-icon name="alert" [size]="18" />{{ error() }}</p>
              }
              <button class="btn btn-primary submit" type="submit" [disabled]="busy() || digits().length !== 6">
                {{ busy() ? t('login.otp.submitting') : t('login.otp.submit') }}
              </button>
              <div class="aside-actions">
                <button type="button" class="btn link" (click)="resend()" [disabled]="countdown() > 0 || busy()">
                  {{ countdown() > 0 ? t('login.otp.resendIn', { s: countdown() }) : t('login.otp.resend') }}
                </button>
                <button type="button" class="btn link" (click)="restart()">{{ t('login.otp.restart') }}</button>
              </div>
            </form>
          }
        </div>

        <footer class="foot">
          <span class="server" data-testid="server" [attr.data-state]="server()" aria-live="polite">{{ serverLabel() }}</span>
          <span>MonTour</span>
        </footer>
      </section>
    </main>
  `,
  styles: `
    .login { min-height: 100dvh; display: grid; grid-template-columns: minmax(0, 1fr); }
    @media (min-width: 900px) {
      .login { grid-template-columns: minmax(0, 1fr) minmax(420px, 560px); }
    }

    /* Le tableau des départs de l'agence */
    .board {
      display: none; background: var(--ink); color: #fff;
      padding: clamp(2rem, 4vw, 3.5rem) clamp(2rem, 5vw, 4.5rem);
      grid-template-rows: auto 1fr auto; gap: 2rem;
    }
    @media (min-width: 900px) { .board { display: grid; } }
    .brand { display: flex; align-items: center; gap: 0.55rem; font-weight: 750; font-size: var(--t1); letter-spacing: -0.01em; }
    .mark {
      position: relative; display: grid; place-items: center; width: 2rem; height: 2rem; border-radius: 6px;
      background: var(--signal); color: var(--signal-ink); font-weight: 850; line-height: 1;
    }
    .mark::after { content: ''; position: absolute; left: 0; right: 0; top: 50%; height: 2px; background: rgba(19, 35, 63, 0.35); }
    .now { align-self: center; }
    .now-label { color: rgba(255, 255, 255, 0.65); margin-bottom: 1rem; }
    .call { display: flex; align-items: center; gap: clamp(1.5rem, 3vw, 2.5rem); }
    .call app-flaps { font-size: clamp(4.5rem, 8.5vw, 8.25rem); }
    .to { display: grid; gap: 0.3rem; }
    .to small { color: rgba(255, 255, 255, 0.65); font-size: var(--t0); }
    .to strong { font-size: var(--t5); font-weight: 800; line-height: 1; }
    .rows { margin-top: 2.5rem; border-top: 1px solid rgba(255, 255, 255, 0.14); max-width: 46rem; }
    .row {
      display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 1.1rem;
      padding: 0.9rem 0; border-bottom: 1px solid rgba(255, 255, 255, 0.14); font-size: var(--t2);
    }
    .row .letter {
      display: grid; place-items: center; width: 1.7rem; height: 1.7rem; border-radius: 5px;
      font-size: var(--t-1); font-weight: 800; color: #fff;
    }
    .row b { font-weight: 750; font-variant-numeric: tabular-nums; }
    .row b span { font-weight: 500; font-size: var(--t1); color: rgba(255, 255, 255, 0.65); margin-left: 0.4rem; }
    .row em { font-style: normal; font-weight: 750; }
    .tagline { display: grid; gap: 0.35rem; color: rgba(255, 255, 255, 0.65); }
    .tagline strong { color: #fff; font-size: var(--t2); font-weight: 750; letter-spacing: -0.01em; }

    /* Le formulaire : bord perforé, comme un ticket détaché du rouleau */
    .pane { position: relative; display: grid; grid-template-rows: auto 1fr auto; gap: 1.5rem; padding: 1.5rem 1.25rem; background: var(--surface); }
    @media (min-width: 900px) {
      .pane { padding: 2.5rem clamp(2rem, 4vw, 4rem); }
      .pane::before {
        content: ''; position: absolute; left: -9px; top: 0; bottom: 0; width: 18px;
        background: radial-gradient(circle at 9px 14px, var(--ink) 7px, transparent 7.5px) 0 0 / 18px 28px repeat-y;
      }
      .brand.small { display: none; }
    }
    .top { display: flex; justify-content: flex-end; }
    .inner { align-self: center; width: min(420px, 100%); justify-self: center; }
    .brand.small { color: var(--ink); margin-bottom: 1.5rem; }
    form { display: grid; gap: 1.15rem; }
    header { display: grid; gap: 0.4rem; margin-bottom: 0.6rem; }
    h1 { font-size: var(--t3); font-weight: 800; letter-spacing: -0.02em; }
    .lead { color: var(--ink-2); }
    .step-icon {
      display: grid; place-items: center; width: 3rem; height: 3rem; border-radius: 50%;
      background: var(--info-soft); color: var(--info); margin-bottom: 0.4rem;
    }
    .pw { position: relative; }
    .pw input { padding-right: 3rem !important; }
    .reveal { position: absolute; right: 2px; top: 2px; min-height: 40px; padding: 0 0.7rem; color: var(--ink-2); }
    .forgot { display: grid; justify-items: end; gap: 0.4rem; margin-top: -0.4rem; }
    .forgot .hint { justify-self: stretch; }
    fieldset { border: 0; padding: 0; margin: 0; min-width: 0; }
    legend { padding: 0; margin-bottom: 0.4rem; }
    .otp { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 0.5rem; }
    .otp input {
      width: 100%; min-width: 0; min-height: 60px !important; padding: 0 !important;
      font-size: var(--t3) !important; font-weight: 750; text-align: center;
      font-variant-numeric: tabular-nums; caret-color: var(--ink);
    }
    .otp input.filled { border-color: var(--ink-2); background: var(--surface, #fff); }
    .submit { width: 100%; min-height: 54px; margin-top: 0.3rem; font-size: var(--t0); }
    .aside-actions { display: flex; justify-content: space-between; gap: 1rem; flex-wrap: wrap; }
    .foot { display: flex; justify-content: space-between; gap: 1rem; font-size: var(--t-1); color: var(--ink-3); }
    .server { display: inline-flex; align-items: center; gap: 0.5rem; font-weight: 700; color: var(--ink-3); }
    .server::before { content: ''; width: 9px; height: 9px; border-radius: 50%; background: currentColor; }
    .server[data-state='agency'], .server[data-state='cloud'] { color: var(--ok); }
    .server[data-state='down'] { color: var(--alert); }
  `,
})
export class LoginPage implements OnInit {
  private readonly auth = inject(AuthStore);
  private readonly api = inject(Api);
  private readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;
  private readonly router = inject(Router);
  private readonly toast = inject(Toaster);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  protected readonly email = signal('');
  protected readonly password = signal('');
  protected readonly showPassword = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected readonly otp = signal<OtpChallenge | null>(null);
  /** Les six chiffres du code, une case chacun ('' = case vide). */
  protected readonly cells = signal<string[]>(Array(6).fill(''));
  protected readonly countdown = signal(0);
  protected readonly forgot = signal(false);
  protected readonly server = signal<ServerState>('checking');
  /** Appels du tableau (décor) : lettre et couleur du service, numéro, guichet. */
  protected readonly rows = [
    { letter: 'K', color: 'var(--line-f)', num: 'K-011', counter: 1 },
    { letter: 'O', color: 'var(--line-c)', num: 'O-007', counter: 4 },
    { letter: 'R', color: 'var(--line-d)', num: 'R-003', counter: 5 },
  ];
  private timer?: ReturnType<typeof setInterval>;

  constructor() {
    this.destroyRef.onDestroy(() => clearInterval(this.timer));
  }

  ngOnInit(): void {
    if (this.auth.isLoggedIn()) void this.router.navigateByUrl(this.auth.homePath());
    this.api
      .health()
      .then((h) => this.server.set(h.mode === 'cloud' ? 'cloud' : 'agency'))
      .catch(() => this.server.set('down'));
  }

  protected serverLabel(): string {
    const s = this.server();
    return this.t(s === 'checking' ? 'login.server.checking' : s === 'down' ? 'login.server.down' : s === 'cloud' ? 'login.server.cloud' : 'login.server.agency');
  }

  /** Choix fait avant la connexion : appliqué tout de suite, enregistré ensuite sur le compte. */
  protected chooseLanguage(l: UiLanguage): void {
    this.i18n.use(l);
    this.i18n.chosenBeforeLogin = true;
  }

  protected val(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }

  protected digits(): string {
    return this.cells().join('');
  }

  protected select(e: Event): void {
    (e.target as HTMLInputElement).select();
  }

  /** Saisie dans une case : chiffres seulement ; plusieurs chiffres (remplissage auto) se répartissent. */
  protected onCell(i: number, e: Event): void {
    const input = e.target as HTMLInputElement;
    const typed = input.value.replace(/\D/g, '');
    if (!input.value) this.setCell(i, '');
    else if (typed) this.spread(i, typed);
    input.value = this.cells()[i];
  }

  protected onKey(i: number, e: KeyboardEvent): void {
    if (e.key === 'Backspace' && !this.cells()[i] && i > 0) {
      e.preventDefault();
      this.setCell(i - 1, '');
      this.focusCell(i - 1);
    } else if (e.key === 'ArrowLeft' && i > 0) {
      e.preventDefault();
      this.focusCell(i - 1);
    } else if (e.key === 'ArrowRight' && i < 5) {
      e.preventDefault();
      this.focusCell(i + 1);
    }
  }

  protected onPaste(i: number, e: ClipboardEvent): void {
    e.preventDefault();
    const pasted = (e.clipboardData?.getData('text') ?? '').replace(/\D/g, '');
    if (pasted) this.spread(pasted.length >= 6 ? 0 : i, pasted);
  }

  private setCell(i: number, digit: string): void {
    this.cells.update((c) => c.map((d, k) => (k === i ? digit : d)));
  }

  private spread(from: number, digits: string): void {
    const next = [...this.cells()];
    const chars = digits.slice(0, 6 - from).split('');
    chars.forEach((d, k) => (next[from + k] = d));
    this.cells.set(next);
    this.focusCell(Math.min(from + chars.length, 5));
  }

  private focusCell(i: number): void {
    this.host.nativeElement.querySelectorAll<HTMLInputElement>('[data-testid=otp] input')[i]?.focus();
  }

  private clearCode(): void {
    this.cells.set(Array(6).fill(''));
  }

  protected async submit(e: Event): Promise<void> {
    e.preventDefault();
    await this.run(async () => {
      const res = await this.auth.login(this.email().trim(), this.password());
      if ('otpRequired' in res) {
        this.password.set('');
        this.otp.set(res);
        this.startCountdown(res.resendInSeconds);
        afterNextRender(() => this.focusCell(0), { injector: this.injector });
        return;
      }
      await this.router.navigateByUrl(this.auth.homePath());
    });
  }

  protected async submitCode(e: Event): Promise<void> {
    e.preventDefault();
    const otp = this.otp();
    if (!otp) return;
    await this.run(async () => {
      await this.auth.verifyOtp(otp.challenge, this.digits(), false);
      await this.router.navigateByUrl(this.auth.homePath());
    });
  }

  protected async resend(): Promise<void> {
    const otp = this.otp();
    if (!otp) return;
    await this.run(async () => {
      const res = await this.auth.resendOtp(otp.challenge);
      this.clearCode();
      this.toast.info(this.t('login.otp.resent'), this.t('login.otp.resentText', { email: otp.email }));
      this.startCountdown(res.resendInSeconds);
    });
  }

  protected restart(): void {
    clearInterval(this.timer);
    this.otp.set(null);
    this.clearCode();
    this.error.set(null);
    this.countdown.set(0);
  }

  private startCountdown(seconds: number): void {
    clearInterval(this.timer);
    this.countdown.set(seconds);
    if (seconds <= 0) return;
    this.timer = setInterval(() => {
      const left = this.countdown() - 1;
      this.countdown.set(Math.max(0, left));
      if (left <= 0) clearInterval(this.timer);
    }, 1000);
  }

  private async run(fn: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await fn();
    } catch (err) {
      this.error.set(apiMessage(err));
    } finally {
      this.busy.set(false);
    }
  }
}
