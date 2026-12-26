import { ChangeDetectionStrategy, Component, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthStore } from '../../core/auth.store';
import type { OtpChallenge } from '../../core/models';
import { Icon } from '../../ui/icon';

/**
 * Connexion du personnel en une ou deux étapes : mot de passe, puis — si activé — code reçu par
 * e-mail, avec l'option de retenir le poste.
 */
@Component({
  selector: 'app-login',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  template: `
    <main class="login">
      <aside class="board" aria-hidden="true">
        <div class="brand"><span class="mark">Q</span> QMS</div>
        <div class="departures">
          <div class="row head"><span>Ticket</span><span>Guichet</span></div>
          <div class="row now"><span class="num">K-024</span><span class="desk">3</span></div>
          <div class="row"><span class="num">C-117</span><span class="desk">1</span></div>
          <div class="row"><span class="num">R-009</span><span class="desk">5</span></div>
        </div>
        <p class="tagline">Chaque client à son tour, chaque guichet au bon moment.</p>
      </aside>

      <section class="pane">
        @if (!otp()) {
          <form (submit)="submit($event)" novalidate>
            <header>
              <h1>Connexion</h1>
              <p class="lead">Agents, chefs d’agence et administrateurs</p>
            </header>
            <div class="field">
              <label for="email">E-mail professionnel</label>
              <input id="email" type="email" autocomplete="username" required [value]="email()" (input)="email.set(val($event))" />
            </div>
            <div class="field">
              <label for="password">Mot de passe</label>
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
                  [attr.aria-label]="showPassword() ? 'Masquer le mot de passe' : 'Afficher le mot de passe'"
                  [attr.aria-pressed]="showPassword()"
                  (click)="showPassword.set(!showPassword())"
                >
                  <app-icon [name]="showPassword() ? 'eye-off' : 'eye'" />
                </button>
              </div>
            </div>
            @if (error()) {
              <p class="notice is-alert" role="alert"><app-icon name="alert" [size]="18" />{{ error() }}</p>
            }
            <button class="btn btn-primary submit" type="submit" [disabled]="busy()">
              {{ busy() ? 'Connexion…' : 'Se connecter' }}
            </button>
          </form>
        } @else {
          <form (submit)="submitCode($event)" novalidate>
            <header>
              <span class="step-icon"><app-icon name="mail" [size]="26" /></span>
              <h1>Vérifiez votre boîte mail</h1>
              <p class="lead">
                Un code à 6 chiffres vient d’être envoyé à <strong>{{ otp()!.email }}</strong>. Il est valable 10 minutes.
              </p>
            </header>
            <div class="field">
              <label for="code">Code de connexion</label>
              <input
                id="code"
                class="code"
                type="text"
                inputmode="numeric"
                autocomplete="one-time-code"
                maxlength="7"
                placeholder="••••••"
                required
                [value]="code()"
                (input)="code.set(val($event))"
              />
            </div>
            @if (otp()!.trustDays > 0) {
              <label class="check">
                <input type="checkbox" [checked]="trust()" (change)="trust.set(checked($event))" />
                <span>Ne plus demander de code sur ce poste pendant {{ otp()!.trustDays }} jours (poste de l’agence uniquement)</span>
              </label>
            }
            @if (error()) {
              <p class="notice is-alert" role="alert"><app-icon name="alert" [size]="18" />{{ error() }}</p>
            }
            @if (info()) {
              <p class="notice is-ok" role="status"><app-icon name="check" [size]="18" />{{ info() }}</p>
            }
            <button class="btn btn-primary submit" type="submit" [disabled]="busy() || digits().length !== 6">
              {{ busy() ? 'Vérification…' : 'Valider le code' }}
            </button>
            <div class="aside-actions">
              <button type="button" class="btn link" (click)="resend()" [disabled]="countdown() > 0 || busy()">
                Renvoyer le code{{ countdown() > 0 ? ' (' + countdown() + ' s)' : '' }}
              </button>
              <button type="button" class="btn link" (click)="restart()">Changer de compte</button>
            </div>
          </form>
        }
      </section>
    </main>
  `,
  styles: `
    .login {
      min-height: 100dvh;
      display: grid;
      grid-template-columns: minmax(0, 1fr);
    }
    @media (min-width: 900px) {
      .login { grid-template-columns: minmax(360px, 5fr) 6fr; }
    }
    .board {
      display: none;
      background: var(--ink);
      color: #fff;
      padding: 2.5rem clamp(2rem, 4vw, 4rem);
      grid-template-rows: auto 1fr auto;
      gap: 2rem;
    }
    @media (min-width: 900px) { .board { display: grid; } }
    .brand { display: flex; align-items: center; gap: 0.6rem; font-weight: 800; font-size: var(--t1); letter-spacing: 0.02em; }
    .mark {
      display: grid; place-items: center; width: 2.1rem; height: 2.1rem; border-radius: 7px;
      background: var(--signal); color: var(--signal-ink); font-weight: 900;
    }
    .departures { align-self: center; display: grid; gap: 0.35rem; max-width: 26rem; }
    .row {
      display: grid; grid-template-columns: 1fr auto; align-items: baseline;
      padding: 0.6rem 0; border-bottom: 1px solid rgba(255, 255, 255, 0.12);
      font-size: var(--t2); font-weight: 700; color: rgba(255, 255, 255, 0.55);
    }
    .row.head { font-size: var(--t-1); font-weight: 600; color: rgba(255, 255, 255, 0.5); }
    .row.now { color: var(--signal); font-size: var(--t4); font-weight: 800; letter-spacing: 0.02em; }
    .row .desk { font-variant-numeric: tabular-nums; }
    .tagline { color: rgba(255, 255, 255, 0.72); max-width: 26rem; font-size: var(--t1); line-height: 1.35; }

    .pane { display: grid; place-items: center; padding: 2rem 1.25rem; }
    form { width: min(400px, 100%); display: grid; gap: 1.15rem; }
    header { display: grid; gap: 0.4rem; margin-bottom: 0.4rem; }
    h1 { font-size: var(--t3); font-weight: 750; }
    .lead { color: var(--ink-2); }
    .lead strong { color: var(--ink); }
    .step-icon {
      display: grid; place-items: center; width: 3rem; height: 3rem; border-radius: 50%;
      background: var(--info-soft); color: var(--info); margin-bottom: 0.4rem;
    }
    .pw { position: relative; }
    .pw input { padding-right: 3rem !important; }
    .reveal { position: absolute; right: 2px; top: 2px; min-height: 40px; padding: 0 0.7rem; color: var(--ink-2); }
    .code {
      font-size: var(--t2) !important; font-weight: 700; letter-spacing: 0.45em; text-align: center;
      font-variant-numeric: tabular-nums; min-height: 60px !important;
    }
    .submit { width: 100%; min-height: 50px; margin-top: 0.3rem; }
    .aside-actions { display: flex; justify-content: space-between; gap: 1rem; flex-wrap: wrap; }
  `,
})
export class LoginPage implements OnInit {
  private readonly auth = inject(AuthStore);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly email = signal('');
  protected readonly password = signal('');
  protected readonly showPassword = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly info = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected readonly otp = signal<OtpChallenge | null>(null);
  protected readonly code = signal('');
  protected readonly trust = signal(false);
  protected readonly countdown = signal(0);
  private timer?: ReturnType<typeof setInterval>;

  constructor() {
    this.destroyRef.onDestroy(() => clearInterval(this.timer));
  }

  ngOnInit(): void {
    if (this.auth.isLoggedIn()) void this.router.navigateByUrl(this.auth.homePath());
  }

  protected val(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }

  protected checked(e: Event): boolean {
    return (e.target as HTMLInputElement).checked;
  }

  protected digits(): string {
    return this.code().replace(/\D/g, '');
  }

  protected async submit(e: Event): Promise<void> {
    e.preventDefault();
    await this.run(async () => {
      const res = await this.auth.login(this.email().trim(), this.password());
      if ('otpRequired' in res) {
        this.password.set('');
        this.otp.set(res);
        this.startCountdown(res.resendInSeconds);
        return;
      }
      await this.router.navigateByUrl(this.auth.homePath());
    });
  }

  protected async submitCode(e: Event): Promise<void> {
    e.preventDefault();
    const otp = this.otp();
    if (!otp) return;
    this.info.set(null);
    await this.run(async () => {
      await this.auth.verifyOtp(otp.challenge, this.digits(), this.trust());
      await this.router.navigateByUrl(this.auth.homePath());
    });
  }

  protected async resend(): Promise<void> {
    const otp = this.otp();
    if (!otp) return;
    this.info.set(null);
    await this.run(async () => {
      const res = await this.auth.resendOtp(otp.challenge);
      this.code.set('');
      this.info.set('Nouveau code envoyé. Le précédent ne fonctionne plus.');
      this.startCountdown(res.resendInSeconds);
    });
  }

  protected restart(): void {
    clearInterval(this.timer);
    this.otp.set(null);
    this.code.set('');
    this.error.set(null);
    this.info.set(null);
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
      this.error.set(err instanceof Error ? err.message : 'Connexion impossible');
    } finally {
      this.busy.set(false);
    }
  }
}
