import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthStore } from '../../core/auth.store';

@Component({
  selector: 'app-login',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="login">
      <form (submit)="submit($event)" novalidate>
        <h1>Connexion</h1>
        <p class="lead">Agents, chefs d’agence et administrateurs</p>
        <div class="field">
          <label for="email">E-mail</label>
          <input id="email" type="email" autocomplete="username" required [value]="email()" (input)="email.set(val($event))" />
        </div>
        <div class="field">
          <label for="password">Mot de passe</label>
          <input
            id="password"
            type="password"
            autocomplete="current-password"
            required
            [value]="password()"
            (input)="password.set(val($event))"
          />
        </div>
        @if (error()) {
          <p class="error" role="alert">{{ error() }}</p>
        }
        <button class="btn btn-primary" type="submit" [disabled]="busy()">{{ busy() ? 'Connexion…' : 'Se connecter' }}</button>
      </form>
    </main>
  `,
  styles: `
    .login { min-height: 100dvh; display: grid; place-items: center; padding: 1.5rem; }
    form { width: min(380px, 100%); display: grid; gap: 1.1rem; background: var(--surface); padding: 2rem; border: 1px solid var(--line); border-radius: var(--r-m); }
    h1 { font-size: var(--t3); }
    .lead { margin: -0.6rem 0 0.4rem; color: var(--ink-2); }
    button { width: 100%; margin-top: 0.5rem; }
  `,
})
export class LoginPage implements OnInit {
  private readonly auth = inject(AuthStore);
  private readonly router = inject(Router);
  protected readonly email = signal('');
  protected readonly password = signal('');
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  ngOnInit(): void {
    if (this.auth.isLoggedIn()) void this.router.navigateByUrl(this.auth.homePath());
  }

  protected val(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }

  protected async submit(e: Event): Promise<void> {
    e.preventDefault();
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.auth.login(this.email().trim(), this.password());
      await this.router.navigateByUrl(this.auth.homePath());
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : 'Connexion impossible');
    } finally {
      this.busy.set(false);
    }
  }
}
