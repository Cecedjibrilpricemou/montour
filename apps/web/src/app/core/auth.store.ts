import { computed, inject, Injectable, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import type { Role } from '@qms/shared';
import type { OtpChallenge, User } from './models';

/** Message d'erreur lisible à partir d'une réponse de l'API. */
export function apiMessage(e: unknown, fallback = 'Le serveur ne répond pas. Vérifiez le réseau.'): string {
  if (e instanceof HttpErrorResponse) {
    const m = e.error?.message;
    if (Array.isArray(m)) return m.join(' ');
    if (typeof m === 'string') return m;
    if (e.status === 0) return fallback;
  }
  return e instanceof Error ? e.message : fallback;
}

/**
 * Session du personnel (agent, chef d'agence, administrateur). La session elle-même est un cookie
 * HttpOnly posé par le serveur et enregistré en base : la page ne voit jamais de jeton et ne garde
 * rien dans le navigateur. Au chargement, `restore()` demande au serveur qui est connecté.
 */
@Injectable({ providedIn: 'root' })
export class AuthStore {
  private readonly http = inject(HttpClient);
  private readonly current = signal<User | null>(null);

  readonly user = this.current.asReadonly();
  readonly isLoggedIn = computed(() => !!this.current());
  readonly homePath = computed(() => AuthStore.homeFor(this.user()?.roles ?? []));

  static homeFor(roles: Role[]): string {
    if (roles.includes('SUPER_ADMIN')) return '/clients';
    if (roles.includes('AGENT')) return '/agent';
    if (roles.includes('ADMIN')) return '/admin';
    return '/supervision';
  }

  /**
   * Première étape : e-mail et mot de passe. Renvoie l'utilisateur (session ouverte) ou, si le
   * code par e-mail est activé, le défi à compléter avec `verifyOtp`.
   */
  async login(email: string, password: string): Promise<User | OtpChallenge> {
    try {
      const res = await firstValueFrom(
        this.http.post<{ user: User } | OtpChallenge>('/api/auth/login', { email, password }),
      );
      if ('otpRequired' in res) return res;
      this.current.set(res.user);
      return res.user;
    } catch (e) {
      throw new Error(apiMessage(e));
    }
  }

  /** Deuxième étape : code reçu par e-mail ; `trustDevice` retient ce poste. */
  async verifyOtp(challenge: string, code: string, trustDevice: boolean): Promise<User> {
    try {
      const res = await firstValueFrom(
        this.http.post<{ user: User }>('/api/auth/otp/verify', { challenge, code, trustDevice }),
      );
      this.current.set(res.user);
      return res.user;
    } catch (e) {
      throw new Error(apiMessage(e));
    }
  }

  async resendOtp(challenge: string): Promise<{ expiresAt: string; resendInSeconds: number }> {
    try {
      return await firstValueFrom(
        this.http.post<{ expiresAt: string; resendInSeconds: number }>('/api/auth/otp/resend', { challenge }),
      );
    } catch (e) {
      throw new Error(apiMessage(e));
    }
  }

  /** Retrouve la session (cookie) auprès du serveur. Sans session ou hors réseau : non connecté. */
  async restore(): Promise<void> {
    // Les versions précédentes gardaient un jeton dans le navigateur : on l'efface.
    localStorage.removeItem('qms.session');
    try {
      this.current.set(await firstValueFrom(this.http.get<User | null>('/api/auth/me')));
    } catch {
      this.current.set(null);
    }
  }

  setUser(user: User | null): void {
    this.current.set(user);
  }

  /** Ferme la session sur le serveur (qui efface le cookie) ; l'utilisateur est oublié quoi qu'il arrive. */
  async logout(): Promise<void> {
    try {
      await firstValueFrom(this.http.post('/api/auth/logout', null));
    } catch {
      /* hors réseau : la session expirera d'elle-même sur le serveur */
    } finally {
      this.current.set(null);
    }
  }

  hasRole(...roles: Role[]): boolean {
    const mine = this.user()?.roles ?? [];
    return mine.includes('SUPER_ADMIN') || roles.some((r) => mine.includes(r));
  }
}
