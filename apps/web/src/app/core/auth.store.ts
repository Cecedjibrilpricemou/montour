import { computed, inject, Injectable, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import type { Role } from '@qms/shared';
import type { User } from './models';

const KEY = 'qms.session';

interface Session {
  token: string;
  user: User | null;
}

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

/** Session du personnel (agent, chef d'agence, administrateur), conservée dans le navigateur. */
@Injectable({ providedIn: 'root' })
export class AuthStore {
  private readonly http = inject(HttpClient);
  private readonly session = signal<Session | null>(read());

  readonly token = computed(() => this.session()?.token ?? null);
  readonly user = computed(() => this.session()?.user ?? null);
  readonly isLoggedIn = computed(() => !!this.token());
  readonly homePath = computed(() => AuthStore.homeFor(this.user()?.roles ?? []));

  static homeFor(roles: Role[]): string {
    if (roles.includes('SUPER_ADMIN')) return '/clients';
    if (roles.includes('AGENT')) return '/agent';
    if (roles.includes('ADMIN') || roles.includes('SUPER_ADMIN')) return '/admin';
    return '/supervision';
  }

  async login(email: string, password: string): Promise<User> {
    try {
      const res = await firstValueFrom(
        this.http.post<{ accessToken: string; user: User }>('/api/auth/login', { email, password }),
      );
      this.setSession(res.accessToken, res.user);
      return res.user;
    } catch (e) {
      throw new Error(apiMessage(e));
    }
  }

  setSession(token: string, user: User | null): void {
    const s = { token, user };
    localStorage.setItem(KEY, JSON.stringify(s));
    this.session.set(s);
  }

  logout(): void {
    localStorage.removeItem(KEY);
    this.session.set(null);
  }

  hasRole(...roles: Role[]): boolean {
    const mine = this.user()?.roles ?? [];
    return mine.includes('SUPER_ADMIN') || roles.some((r) => mine.includes(r));
  }
}

function read(): Session | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}
