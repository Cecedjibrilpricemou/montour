import { Injectable, signal } from '@angular/core';
import { apiMessage } from './auth.store';

export type ToastKind = 'success' | 'error' | 'warning' | 'info';

export interface Toast {
  id: number;
  kind: ToastKind;
  /** Ce qui s'est passé, en quelques mots (« Compte créé »). */
  title: string;
  /** Le détail utile : pour qui, où, et la suite à donner. */
  text?: string;
  /** Durée d'affichage totale, en millisecondes. */
  duration: number;
  /** Relances du même message (la barre de temps repart). */
  round: number;
}

/** Durées d'affichage : une erreur reste plus longtemps, le temps de la lire et d'agir. */
export const TOAST_DURATION: Record<ToastKind, number> = {
  success: 5_000,
  info: 6_000,
  warning: 8_000,
  error: 10_000,
};

/** Au-delà, la plus ancienne notification disparaît. */
const MAX_VISIBLE = 4;

/**
 * Notifications passagères du personnel (« toasts ») : résultat d'une action, enregistrée ou non.
 * Une notification se ferme seule après sa durée, ou par sa croix ; le survol ou le focus clavier
 * met le compte à rebours en pause. Les erreurs qui empêchent d'utiliser une page (chargement
 * impossible) restent affichées dans la page.
 */
@Injectable({ providedIn: 'root' })
export class Toaster {
  private readonly list = signal<Toast[]>([]);
  readonly items = this.list.asReadonly();

  private next = 1;
  private readonly timers = new Map<number, { handle: ReturnType<typeof setTimeout>; endsAt: number; left: number }>();

  success(title: string, text?: string): number {
    return this.show('success', title, text);
  }
  info(title: string, text?: string): number {
    return this.show('info', title, text);
  }
  warning(title: string, text?: string): number {
    return this.show('warning', title, text);
  }
  error(title: string, text?: string): number {
    return this.show('error', title, text);
  }
  /** Échec d'une requête : le message du serveur, qui dit quoi faire, en détail. */
  failure(title: string, e: unknown, fallback?: string): number {
    return this.show('error', title, apiMessage(e, fallback));
  }

  show(kind: ToastKind, title: string, text?: string): number {
    // La même notification déjà visible : on relance sa durée au lieu d'en empiler une seconde.
    const same = this.list().find((t) => t.kind === kind && t.title === title && t.text === text);
    if (same) {
      this.arm(same.id, same.duration);
      return same.id;
    }
    const toast: Toast = { id: this.next++, kind, title, text, duration: TOAST_DURATION[kind], round: 0 };
    this.list.update((l) => [...l, toast]);
    this.arm(toast.id, toast.duration);
    for (const old of this.list().slice(0, -MAX_VISIBLE)) this.dismiss(old.id);
    return toast.id;
  }

  dismiss(id: number): void {
    const t = this.timers.get(id);
    if (t) clearTimeout(t.handle);
    this.timers.delete(id);
    this.list.update((l) => l.filter((x) => x.id !== id));
  }

  clear(): void {
    for (const t of this.timers.values()) clearTimeout(t.handle);
    this.timers.clear();
    this.list.set([]);
  }

  /** Survol ou focus : le temps restant est gardé. */
  pause(id: number): void {
    const t = this.timers.get(id);
    if (!t || this.paused.has(id)) return;
    clearTimeout(t.handle);
    t.left = Math.max(0, t.endsAt - Date.now());
    this.paused.add(id);
  }

  resume(id: number): void {
    const t = this.timers.get(id);
    if (!t || !this.paused.has(id)) return;
    this.paused.delete(id);
    this.arm(id, t.left, false);
  }

  private readonly paused = new Set<number>();

  /** `restart` : la notification repart de zéro (même message redemandé), barre de temps comprise. */
  private arm(id: number, ms: number, restart = true): void {
    const t = this.timers.get(id);
    if (t) clearTimeout(t.handle);
    this.paused.delete(id);
    if (restart && t) this.list.update((l) => l.map((x) => (x.id === id ? { ...x, round: x.round + 1 } : x)));
    this.timers.set(id, { handle: setTimeout(() => this.dismiss(id), ms), endsAt: Date.now() + ms, left: ms });
  }
}
