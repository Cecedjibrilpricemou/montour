import { Injectable, signal } from '@angular/core';

/** Ce qu'une page demande au cadre avant la déconnexion (le poste agent ferme son guichet). */
export interface LogoutPolicy {
  /** Raison d'empêcher la déconnexion (client en cours), sinon null. */
  blocked: string | null;
  /** Précision affichée dans la confirmation (« Votre guichet sera fermé »). */
  note: string | null;
  /** Action menée juste avant la déconnexion. */
  before: (() => Promise<void>) | null;
}

const NONE: LogoutPolicy = { blocked: null, note: null, before: null };

/** État partagé entre les pages et le cadre de l'application. */
@Injectable({ providedIn: 'root' })
export class ShellState {
  readonly logout = signal<LogoutPolicy>(NONE);

  setLogoutPolicy(p: Partial<LogoutPolicy>): void {
    this.logout.set({ ...NONE, ...p });
  }

  clearLogoutPolicy(): void {
    this.logout.set(NONE);
  }
}
