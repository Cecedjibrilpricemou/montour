import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { Api } from './api';
import { AuthStore } from './auth.store';
import type { Profile } from './models';

export const ROLE_LABELS: Record<string, string> = {
  AGENT: 'Agent',
  SUPERVISOR: 'Chef d’agence',
  ADMIN: 'Administrateur',
  RECEPTION: 'Accueil',
  AUDITOR: 'Auditeur',
  SUPER_ADMIN: 'Super-administrateur',
};

/** Rôle mis en avant (le plus large) quand un compte en a plusieurs. */
export function mainRole(roles: readonly string[]): string {
  const main = ['SUPER_ADMIN', 'ADMIN', 'SUPERVISOR', 'AUDITOR', 'RECEPTION', 'AGENT'].find((r) => roles.includes(r));
  return main ? ROLE_LABELS[main] : '';
}

export function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
}

/**
 * Profil de la personne connectée, partagé par le cadre de l'application (menu, avatar) et la
 * page « Mon profil » : chargé à la connexion, mis à jour après chaque modification.
 */
@Injectable({ providedIn: 'root' })
export class ProfileStore {
  private readonly api = inject(Api);
  private readonly auth = inject(AuthStore);
  private readonly current = signal<Profile | null>(null);

  readonly profile = this.current.asReadonly();
  /** Nom affiché : celui du profil, sinon celui de la session (avant le chargement). */
  readonly name = computed(() => this.current()?.fullName ?? this.auth.user()?.fullName ?? '');
  readonly initials = computed(() => initialsOf(this.name()));
  readonly role = computed(() => mainRole(this.current()?.roles ?? this.auth.user()?.roles ?? []));
  /** Adresse de la photo ; le paramètre change avec la photo pour contourner le cache. */
  readonly photoUrl = computed(() => {
    const p = this.current();
    return p?.hasPhoto ? `/api/me/photo?v=${encodeURIComponent(p.photoUpdatedAt ?? '')}` : null;
  });

  constructor() {
    // Nouvelle personne connectée : son profil ; déconnexion : on oublie.
    effect(() => {
      const id = this.auth.user()?.id;
      untracked(() => {
        if (!id) this.current.set(null);
        else if (this.current()?.id !== id) void this.load();
      });
    });
  }

  private pending: Promise<void> | null = null;

  /** Recharge le profil ; les appels simultanés partagent la même requête. */
  load(): Promise<void> {
    this.pending ??= this.api
      .profile()
      .then((p) => this.current.set(p))
      .catch(() => {
        /* hors réseau : le nom de la session suffit en attendant */
      })
      .finally(() => (this.pending = null));
    return this.pending;
  }

  set(p: Profile): void {
    this.current.set(p);
    const u = this.auth.user();
    if (u && u.fullName !== p.fullName) this.auth.setUser({ ...u, fullName: p.fullName });
  }
}
