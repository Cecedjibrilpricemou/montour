import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { Subject } from 'rxjs';
import { RealtimeEvent } from '@qms/shared';
import { Api } from './api';
import { AuthStore } from './auth.store';
import type { VisitNotification } from './models';
import { Realtime, type RealtimeConnection } from './realtime';
import { Toaster } from './toast';

/**
 * Alertes de visite du personnel (slides 7 et 8), où qu'il soit dans l'application : quand un
 * visiteur arrive pour lui, une notification le dit et « Mes visiteurs » affiche le nombre de
 * messages non lus. Les messages sont la copie des e-mails envoyés.
 */
@Injectable({ providedIn: 'root' })
export class VisitAlerts {
  private readonly api = inject(Api);
  private readonly realtime = inject(Realtime);
  private readonly toast = inject(Toaster);
  private conn: RealtimeConnection | null = null;

  private readonly list = signal<VisitNotification[]>([]);
  readonly messages = this.list.asReadonly();
  readonly unread = computed(() => this.list().filter((n) => !n.readAt).length);
  /** Un visiteur vient d'arriver : les pages concernées se rechargent. */
  readonly arrivals$ = new Subject<{ visitId: string; title: string }>();

  constructor() {
    // Déconnexion ou session terminée : plus de connexion ni de messages de la personne en mémoire.
    const auth = inject(AuthStore);
    effect(() => {
      if (!auth.user()) untracked(() => this.stop());
    });
  }

  /** Écoute les alertes (une seule connexion pour toute l'application). */
  start(): void {
    if (this.conn) return;
    this.conn = this.realtime.connect({ staff: true });
    this.conn.on<{ visitId: string; title: string; reminder?: boolean }>(RealtimeEvent.VISIT_ALERT).subscribe((a) => {
      // Rappel (pas de réponse après quelques minutes) : avertissement, plus visible.
      if (a.reminder) this.toast.warning(a.title, 'Votre visiteur attend toujours votre réponse : recevoir, patienter ou refuser, depuis « Mes visiteurs ».');
      else this.toast.info(a.title, 'Répondez depuis « Mes visiteurs » : recevoir, patienter ou refuser.');
      void this.refresh();
      this.arrivals$.next(a);
    });
  }

  /** Recharge les messages ; une panne laisse la liste telle quelle. */
  async refresh(): Promise<void> {
    try {
      this.list.set(await this.api.myNotifications());
    } catch {
      // Hors connexion : les messages reviendront au prochain rechargement.
    }
  }

  async markRead(id: string): Promise<void> {
    await this.api.readNotification(id);
    const now = new Date().toISOString();
    this.list.update((l) => l.map((n) => (n.id === id ? { ...n, readAt: now } : n)));
  }

  stop(): void {
    this.conn?.close();
    this.conn = null;
    this.list.set([]);
  }
}
