import { Injectable, signal } from '@angular/core';

const KEY = 'qms.deviceToken';

/**
 * Jeton d'appairage de l'équipement (borne, grand écran, écran de guichet).
 * Saisi une fois à l'installation, ou passé dans l'adresse : `?jeton=…` (retiré ensuite de l'adresse).
 */
@Injectable({ providedIn: 'root' })
export class DeviceStore {
  readonly token = signal<string | null>(localStorage.getItem(KEY));

  pair(token: string): void {
    localStorage.setItem(KEY, token);
    this.token.set(token);
  }

  unpair(): void {
    localStorage.removeItem(KEY);
    this.token.set(null);
  }

  /** Lit `?jeton=` dans l'adresse, l'enregistre et le retire de la barre d'adresse. */
  captureFromUrl(): void {
    const url = new URL(window.location.href);
    const t = url.searchParams.get('jeton');
    if (!t) return;
    this.pair(t);
    url.searchParams.delete('jeton');
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  }
}
