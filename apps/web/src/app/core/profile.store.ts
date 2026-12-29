import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import type { UiLanguage } from '@qms/shared';
import { Api } from './api';
import { AuthStore } from './auth.store';
import { I18n, type I18nKey } from './i18n';
import type { Profile } from './models';

/** Rôle mis en avant (le plus large) quand un compte en a plusieurs. */
export function mainRole(roles: readonly string[]): string | null {
  return ['SUPER_ADMIN', 'ADMIN', 'SUPERVISOR', 'AUDITOR', 'RECEPTION', 'AGENT'].find((r) => roles.includes(r)) ?? null;
}

/** Nom d'un rôle dans la langue de l'interface. */
export function roleLabel(t: I18n['t'], role: string): string {
  return t(`role.${role}` as I18nKey) === `role.${role}` ? role : t(`role.${role}` as I18nKey);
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
  private readonly i18n = inject(I18n);
  private readonly current = signal<Profile | null>(null);

  readonly profile = this.current.asReadonly();
  /** Nom affiché : celui du profil, sinon celui de la session (avant le chargement). */
  readonly name = computed(() => this.current()?.fullName ?? this.auth.user()?.fullName ?? '');
  readonly initials = computed(() => initialsOf(this.name()));
  readonly role = computed(() => {
    const r = mainRole(this.current()?.roles ?? this.auth.user()?.roles ?? []);
    return r ? roleLabel(this.i18n.t, r) : '';
  });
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
      .then((p) => this.applyLanguage(p))
      .then((p) => this.current.set(p))
      .catch(() => {
        /* hors réseau : le nom de la session suffit en attendant */
      })
      .finally(() => (this.pending = null));
    return this.pending;
  }

  /**
   * Langue choisie sur la page de connexion : enregistrée sur le compte. Sinon, celle du compte
   * s'applique (elle suit la personne d'un appareil à l'autre).
   */
  private async applyLanguage(p: Profile): Promise<Profile> {
    if (!this.i18n.chosenBeforeLogin) {
      this.i18n.use(p.uiLanguage);
      return p;
    }
    this.i18n.chosenBeforeLogin = false;
    if (p.uiLanguage === this.i18n.lang()) return p;
    return this.api.setLanguage(this.i18n.lang()).catch(() => p);
  }

  /** Change la langue de l'interface tout de suite ; connecté, l'enregistre aussi sur le compte. */
  async chooseLanguage(lang: UiLanguage): Promise<void> {
    this.i18n.use(lang);
    if (!this.auth.user()) {
      this.i18n.chosenBeforeLogin = true;
      return;
    }
    this.set(await this.api.setLanguage(lang));
  }

  set(p: Profile): void {
    this.current.set(p);
    const u = this.auth.user();
    if (u && u.fullName !== p.fullName) this.auth.setUser({ ...u, fullName: p.fullName });
  }
}
